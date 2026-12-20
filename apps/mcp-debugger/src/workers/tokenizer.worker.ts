import Tokenizer, { type Encoding } from 'ai-tokenizer';
import type {
  AnalysisResult,
  CategoryBreakdown,
  FieldBreakdown,
  LintFinding,
  PayloadMode,
  TokenCategory,
  ToolAttribution,
  WorkerInitializationStatus,
  WorkerRequest,
  WorkerResponse,
  WorkerStatusMessage,
} from '../types/payload';

type EncodingId = WorkerRequest['encoding'];
type PayloadFormat = AnalysisResult extends { format: infer F } ? F : string;

interface NormalizedTool {
  name: string;
  descriptionText: string;
  schemaValue: unknown;
  rawTool: unknown;
}

type TokenizerLike = {
  encode: (text: string) => unknown;
};

interface TokenizerInitialization {
  tokenizer: TokenizerLike;
  resultEncoding: AnalysisResult['encoding'];
  workerStatus: WorkerInitializationStatus;
}

const CATEGORY_LABELS: Record<TokenCategory, string> = {
  tool_descriptions: 'Tool descriptions',
  param_descriptions: 'Param descriptions',
  enums: 'Enums',
  names_and_keys: 'Names & keys',
  structure_overhead: 'Structure / overhead',
};

const encoder = new TextEncoder();
const tokenizerCache = new Map<string, Promise<TokenizerInitialization>>();
let warnedEncodeShape = false;

function byteLength(text: string): number {
  return encoder.encode(text).length;
}

function estimateTokensFromBytes(text: string): number {
  return Math.max(1, Math.ceil(byteLength(text) / 4));
}

function reportWorkerStatus(status: WorkerInitializationStatus): void {
  const message: WorkerStatusMessage = { type: 'worker-status', status };
  self.postMessage(message);
}

function createByteEstimatorInitialization(
  encoding: string,
  reason: string
): TokenizerInitialization {
  return {
    tokenizer: {
      encode: (text: string) => ({
        length: estimateTokensFromBytes(text),
      }),
    },
    resultEncoding: 'byte_estimator',
    workerStatus: {
      status: 'fallback',
      encoding,
      initMessage: `Fallback to byte estimator: ${reason}`,
      lastInitAt: new Date().toISOString(),
    },
  };
}

function countTokens(text: string, tokenizer: TokenizerLike): number {
  if (!text) return 0;

  let encoded: unknown;
  try {
    encoded = tokenizer?.encode?.(text);
  } catch {
    return estimateTokensFromBytes(text);
  }

  if (Array.isArray(encoded)) {
    return encoded.length;
  }

  if (
    encoded !== null &&
    typeof encoded === 'object' &&
    typeof (encoded as { length?: unknown }).length === 'number'
  ) {
    return (encoded as { length: number }).length;
  }

  if (!warnedEncodeShape) {
    warnedEncodeShape = true;
    console.warn('[tokenizer.worker] Unexpected encode() return value:', encoded);
  }

  return estimateTokensFromBytes(text);
}

function isEncodingId(value: unknown): value is EncodingId {
  return (
    value === 'claude' ||
    value === 'cl100k_base' ||
    value === 'o200k_base'
  );
}

function isNumericRecord(value: unknown): value is Record<string, number> {
  return (
    isPlainObject(value) &&
    Object.values(value).every((entry) => Number.isFinite(entry))
  );
}

function isEncodingData(value: unknown): value is Encoding {
  if (
    !isPlainObject(value) ||
    typeof value.name !== 'string' ||
    value.name.length === 0 ||
    typeof value.pat_str !== 'string' ||
    !isNumericRecord(value.special_tokens) ||
    !isNumericRecord(value.stringEncoder) ||
    !isPlainObject(value.decoder) ||
    !Array.isArray(value.binaryEncoder)
  ) {
    return false;
  }

  try {
    new RegExp(value.pat_str, 'ug');
  } catch {
    return false;
  }

  for (const entry of value.binaryEncoder) {
    if (
      !Array.isArray(entry) ||
      entry.length < 2 ||
      !(entry[0] instanceof Uint8Array) ||
      typeof entry[1] !== 'number' ||
      !Number.isFinite(entry[1])
    ) {
      return false;
    }
  }

  return Object.values(value.decoder).every(
    (entry) => typeof entry === 'string' || entry instanceof Uint8Array
  );
}

async function loadEncoding(encoding: EncodingId): Promise<Encoding> {
  switch (encoding) {
    case 'claude':
      return import('ai-tokenizer/encoding/claude');
    case 'cl100k_base':
      return import('ai-tokenizer/encoding/cl100k_base');
    case 'o200k_base':
      return import('ai-tokenizer/encoding/o200k_base');
  }

  const exhaustiveCheck: never = encoding;
  throw new Error(`Unsupported tokenizer encoding: ${exhaustiveCheck}`);
}

async function getTokenizer(
  requestedEncoding: unknown
): Promise<TokenizerInitialization> {
  if (!isEncodingId(requestedEncoding)) {
    const encoding =
      typeof requestedEncoding === 'string' && requestedEncoding.length > 0
        ? requestedEncoding
        : 'unknown';
    const reason =
      encoding === 'unknown'
        ? 'No encoding was requested.'
        : `Unsupported encoding "${encoding}".`;
    const initialization = createByteEstimatorInitialization(
      encoding,
      reason
    );
    console.warn('[tokenizer.worker]', initialization.workerStatus.initMessage);
    reportWorkerStatus(initialization.workerStatus);
    return initialization;
  }

  const key = requestedEncoding;
  const cached = tokenizerCache.get(key);
  if (cached) {
    const initialization = await cached;
    reportWorkerStatus(initialization.workerStatus);
    return initialization;
  }

  const promise = (async (): Promise<TokenizerInitialization> => {
    try {
      const encodingData = await loadEncoding(key);
      if (!isEncodingData(encodingData)) {
        throw new Error(`Invalid encoding data for "${key}".`);
      }
      return {
        tokenizer: new Tokenizer(encodingData),
        resultEncoding: key,
        workerStatus: {
          status: 'ready',
          encoding: key,
          initMessage: 'Initialized encoder',
          lastInitAt: new Date().toISOString(),
        },
      };
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : 'Tokenizer initialization failed.';
      const initialization = createByteEstimatorInitialization(key, reason);
      console.warn('[tokenizer.worker]', initialization.workerStatus.initMessage);
      return initialization;
    }
  })();

  tokenizerCache.set(key, promise);
  const initialization = await promise;
  reportWorkerStatus(initialization.workerStatus);
  return initialization;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeToolArray(items: unknown[]): NormalizedTool[] {
  return items.map((item, idx) => {
    if (!isPlainObject(item)) {
      return {
        name: `tool_${idx + 1}`,
        descriptionText: '',
        schemaValue: item,
        rawTool: item,
      };
    }

    const name =
      typeof item.name === 'string' && item.name.trim()
        ? item.name.trim()
        : `tool_${idx + 1}`;
    const descriptionText =
      typeof item.description === 'string' ? item.description : '';
    const schemaValue =
      item.inputSchema ?? item.input_schema ?? item.parameters ?? item;

    return {
      name,
      descriptionText,
      schemaValue,
      rawTool: item,
    };
  });
}

interface RuntimeExtraction {
  tools: NormalizedTool[];
  textBlocks: Array<{ toolName: string; path: string; text: string }>;
  contentItemCount: number;
}

function containsSchemaMarker(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsSchemaMarker);
  if (!isPlainObject(value)) return false;
  if ('inputSchema' in value || 'input_schema' in value) return true;
  return Object.values(value).some(containsSchemaMarker);
}

function hasDefinitionPayload(parsed: unknown): boolean {
  if (!isPlainObject(parsed)) return false;
  const result = isPlainObject(parsed.result) ? parsed.result : null;
  return (
    Array.isArray(parsed.tools) ||
    Array.isArray(parsed.functions) ||
    Boolean(result && Array.isArray(result.tools)) ||
    containsSchemaMarker(parsed)
  );
}

function hasRuntimePayload(parsed: unknown): boolean {
  if (Array.isArray(parsed)) {
    return parsed.some(
      (item) =>
        isPlainObject(item) &&
        item.type === 'text' &&
        typeof item.text === 'string'
    );
  }
  if (!isPlainObject(parsed)) return false;
  const result = isPlainObject(parsed.result) ? parsed.result : null;
  return (
    Array.isArray(parsed.content) ||
    Boolean(result && Array.isArray(result.content)) ||
    typeof parsed.isError === 'boolean' ||
    Boolean(result && typeof result.isError === 'boolean')
  );
}

function extractRuntimeTools(parsed: unknown): RuntimeExtraction {
  const envelope = Array.isArray(parsed)
    ? { content: parsed }
    : isPlainObject(parsed)
      ? isPlainObject(parsed.result)
        ? parsed.result
        : parsed
      : null;
  const content: unknown[] =
    envelope && Array.isArray(envelope.content) ? envelope.content : [];
  const textBlocks: RuntimeExtraction['textBlocks'] = [];
  const tools: NormalizedTool[] = content.map((block, index) => {
    const toolName =
      isPlainObject(block) && typeof block.name === 'string' && block.name.trim()
        ? block.name.trim()
        : `content_${index + 1}`;
    let value = block;

    if (isPlainObject(block) && typeof block.text === 'string') {
      const path = `content[${index}].text`;
      try {
        value = JSON.parse(block.text) as unknown;
        if (typeof value !== 'string') {
          textBlocks.push({ toolName, path, text: block.text });
        }
      } catch {
        value = block.text;
      }
    }

    return {
      name: toolName,
      descriptionText: '',
      schemaValue: value,
      rawTool: value,
    };
  });

  if (envelope && envelope.structuredContent !== undefined) {
    tools.push({
      name: 'structured_content',
      descriptionText: '',
      schemaValue: envelope.structuredContent,
      rawTool: envelope.structuredContent,
    });
  }
  if (envelope && envelope.metadata !== undefined) {
    tools.push({
      name: 'metadata',
      descriptionText: '',
      schemaValue: envelope.metadata,
      rawTool: envelope.metadata,
    });
  }

  if (tools.length === 0) {
    const fallback = envelope ?? parsed;
    tools.push({
      name: 'runtime_result',
      descriptionText: '',
      schemaValue: fallback,
      rawTool: fallback,
    });
  }

  return { tools, textBlocks, contentItemCount: content.length };
}

function uniformObjectArray(value: unknown[]): boolean {
  if (value.length < 2 || !value.every(isPlainObject)) return false;
  const firstKeys = Object.keys(value[0]).sort();
  return value.every((item) => {
    const keys = Object.keys(item).sort();
    return (
      keys.length === firstKeys.length &&
      keys.every((key, index) => key === firstKeys[index])
    );
  });
}

function looksLikeInlineBlob(value: string, key: string): boolean {
  if (/^data:[^,]+;base64,/i.test(value)) return true;
  const compact = value.replace(/\s/g, '');
  const base64Like =
    compact.length >= 512 &&
    compact.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(compact);
  return (
    (base64Like && /(base64|blob|binary|image|audio|video|data)/i.test(key)) ||
    (base64Like && compact.length >= 4096)
  );
}

interface RuntimeLintResult {
  findings: LintFinding[];
  repeatedRowArrays: number;
  inlineBlobCount: number;
  estimatedPaginationSavingsTokens: number;
  largestUniformRowArray?: {
    path: string;
    totalRows: number;
    estimatedArrayTokens: number;
  };
}

function buildRuntimeLintFindings(
  extraction: RuntimeExtraction,
  tokenizer: TokenizerLike,
  totalTokens: number
): RuntimeLintResult {
  const findings: LintFinding[] = [];
  const findingIds = new Set<string>();
  let repeatedRowArrays = 0;
  let inlineBlobCount = 0;
  let estimatedPaginationSavingsTokens = 0;
  let largestUniformRowArray: RuntimeLintResult['largestUniformRowArray'];

  const addFinding = (finding: LintFinding) => {
    if (findingIds.has(finding.id)) return;
    findingIds.add(finding.id);
    findings.push(finding);
  };

  const inspectString = (
    value: string,
    path: string,
    toolName: string,
    inspectInlineBlob = true
  ) => {
    const tokens = countTokens(value, tokenizer);
    if (tokens > 1000) {
      addFinding({
        id: `runtime-text-${path}`,
        rule: 'runtime.oversized-text-blob',
        severity: 'warn',
        toolName,
        path,
        message: `Text uses ${tokens.toLocaleString()} tokens. Truncate it or return a resource/URI reference.`,
        estimatedTokenImpact: Math.max(0, tokens - 1000),
      });
    }

    const key = path.split('.').pop() ?? '';
    if (inspectInlineBlob && looksLikeInlineBlob(value, key)) {
      inlineBlobCount += 1;
      addFinding({
        id: `runtime-inline-${path}`,
        rule: 'runtime.inline-blob',
        severity: 'warn',
        toolName,
        path,
        message: 'Inline binary or base64 content is inflating the response. Return a URI or resource handle instead.',
        estimatedTokenImpact: tokens,
      });
    }
  };

  const inspectValue = (
    value: unknown,
    path: string,
    toolName: string
  ): void => {
    if (typeof value === 'string') {
      inspectString(value, path, toolName);
      return;
    }
    if (Array.isArray(value)) {
      if (value.length >= 2 && value.every(isPlainObject)) {
        const serialized = JSON.stringify(value) ?? '[]';
        const arrayTokens = countTokens(serialized, tokenizer);
        const isUniform = uniformObjectArray(value);
        if (
          isUniform &&
          (!largestUniformRowArray ||
            arrayTokens > largestUniformRowArray.estimatedArrayTokens)
        ) {
          largestUniformRowArray = {
            path,
            totalRows: value.length,
            estimatedArrayTokens: arrayTokens,
          };
        }
        const keys = new Set(
          value.flatMap((row) => (isPlainObject(row) ? Object.keys(row) : []))
        );
        const keyOccurrences = value.reduce(
          (sum, row) => sum + (isPlainObject(row) ? Object.keys(row).length : 0),
          0
        );
        const repetitionRatio =
          keyOccurrences > 0
            ? (keyOccurrences - keys.size) / keyOccurrences
            : 0;

        if (
          isUniform &&
          (value.length >= 15 || arrayTokens > 1500)
        ) {
          const targetRows = Math.min(10, value.length);
          const projectedSavings =
            value.length > targetRows
              ? Math.round(arrayTokens * ((value.length - targetRows) / value.length))
              : Math.max(0, arrayTokens - 1500);
          estimatedPaginationSavingsTokens += projectedSavings;
          addFinding({
            id: `runtime-array-${path}`,
            rule: 'runtime.unpaginated-array',
            severity: 'warn',
            toolName,
            path,
            message: `Uniform array has ${value.length} rows (~${arrayTokens.toLocaleString()} tokens). Add limit/cursor pagination or project only needed fields.`,
            estimatedTokenImpact: projectedSavings,
          });
        }

        if (value.length >= 10 && repetitionRatio >= 0.75) {
          repeatedRowArrays += 1;
          addFinding({
            id: `runtime-keys-${path}`,
            rule: 'runtime.repeated-keys',
            severity: 'info',
            toolName,
            path,
            message: `${keys.size} keys repeat across ${value.length} rows. Consider field projection; compact/columnar output can reduce repetition but may be harder to consume.`,
            estimatedTokenImpact: Math.round(
              arrayTokens * Math.min(0.5, repetitionRatio * 0.3)
            ),
          });
        }
      }
      value.forEach((item, index) =>
        inspectValue(item, `${path}[${index}]`, toolName)
      );
      return;
    }
    if (isPlainObject(value)) {
      Object.entries(value).forEach(([key, child]) =>
        inspectValue(child, `${path}.${key}`, toolName)
      );
    }
  };

  extraction.textBlocks.forEach((block) =>
    inspectString(block.text, block.path, block.toolName, false)
  );
  extraction.tools.forEach((tool) =>
    inspectValue(tool.schemaValue, tool.name, tool.name)
  );

  return {
    findings,
    repeatedRowArrays,
    inlineBlobCount,
    estimatedPaginationSavingsTokens: Math.min(
      totalTokens,
      estimatedPaginationSavingsTokens
    ),
    largestUniformRowArray,
  };
}

function extractTools(parsed: unknown): {
  format: PayloadFormat;
  tools: NormalizedTool[];
} {
  if (isPlainObject(parsed)) {
    const resultObj = isPlainObject(parsed.result) ? parsed.result : null;
    if (resultObj && Array.isArray(resultObj.tools)) {
      return {
        format: 'mcp_tools_list' as PayloadFormat,
        tools: normalizeToolArray(resultObj.tools),
      };
    }

    if (Array.isArray(parsed.tools)) {
      return {
        format: 'mcp_tools_list' as PayloadFormat,
        tools: normalizeToolArray(parsed.tools),
      };
    }

    if (Array.isArray(parsed.functions)) {
      return {
        format: 'openai_tools' as PayloadFormat,
        tools: normalizeToolArray(parsed.functions),
      };
    }
  }

  if (Array.isArray(parsed)) {
    const first = parsed[0];
    if (isPlainObject(first) && isPlainObject(first.function)) {
      return {
        format: 'openai_tools' as PayloadFormat,
        tools: normalizeToolArray(
          parsed.map((item) => (isPlainObject(item) ? item.function : item))
        ),
      };
    }
    if (isPlainObject(first) && 'input_schema' in first) {
      return {
        format: 'anthropic_tools' as PayloadFormat,
        tools: normalizeToolArray(parsed),
      };
    }
    return {
      format: 'mcp_tools_list' as PayloadFormat,
      tools: normalizeToolArray(parsed),
    };
  }

  return {
    format: 'raw_json' as PayloadFormat,
    tools: [
      {
        name: 'payload_root',
        descriptionText: '',
        schemaValue: parsed,
        rawTool: parsed,
      },
    ],
  };
}

function classifyFieldCategory(path: string): TokenCategory {
  if (/(?:^|\.)description$/.test(path)) {
    const depth = path.split('.').length;
    return depth <= 2 ? 'tool_descriptions' : 'param_descriptions';
  }
  if (/\.enum(?:\[\d+\])?$/.test(path)) {
    return 'enums';
  }
  if (/(?:^|\.)name$/.test(path) || /\.required(?:\[\d+\])?$/.test(path)) {
    return 'names_and_keys';
  }
  return 'structure_overhead';
}

function collectLeafFields(
  value: unknown,
  currentPath: string,
  tokenizer: TokenizerLike,
  out: FieldBreakdown[],
  categoryTotals: Record<TokenCategory, number>
): void {
  if (value === null || typeof value !== 'object') {
    const serialized = JSON.stringify(value) ?? '';
    const tokens = countTokens(serialized, tokenizer);
    const path = currentPath || '$';
    const category = classifyFieldCategory(path);

    categoryTotals[category] += tokens;
    out.push({
      path,
      tokens,
      bytes: byteLength(serialized),
    });
    return;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      categoryTotals.structure_overhead += 1;
      out.push({ path: `${currentPath}[]`, tokens: 1, bytes: 2 });
      return;
    }
    value.forEach((item, idx) => {
      collectLeafFields(
        item,
        `${currentPath}[${idx}]`,
        tokenizer,
        out,
        categoryTotals
      );
    });
    return;
  }

  for (const [key, val] of Object.entries(value)) {
    const nextPath = currentPath ? `${currentPath}.${key}` : key;
    collectLeafFields(val, nextPath, tokenizer, out, categoryTotals);
  }
}

function measureNestingDepth(value: unknown, depth = 0): number {
  if (!value || typeof value !== 'object') return depth;
  if (Array.isArray(value)) {
    return value.reduce(
      (max, item) => Math.max(max, measureNestingDepth(item, depth + 1)),
      depth
    );
  }
  return Object.values(value).reduce(
    (max, val) => Math.max(max, measureNestingDepth(val, depth + 1)),
    depth
  );
}

function countUndocumentedNestedProps(
  schema: unknown,
  insideProperties = false
): number {
  if (!isPlainObject(schema)) return 0;
  let missing = 0;

  if (insideProperties && !('description' in schema)) {
    missing += 1;
  }

  const props = schema.properties;
  if (isPlainObject(props)) {
    for (const propSchema of Object.values(props)) {
      missing += countUndocumentedNestedProps(propSchema, true);
    }
  }

  if (isPlainObject(schema.items)) {
    missing += countUndocumentedNestedProps(schema.items, insideProperties);
  }

  return missing;
}

function buildLintFindings(
  attributions: ToolAttribution[],
  tools: NormalizedTool[],
  tokenizer: TokenizerLike
): LintFinding[] {
  const findings: LintFinding[] = [];
  const seenDescriptions = new Map<string, string>();

  attributions.forEach((attr, idx) => {
    const tool = tools[idx];
    const normalizedDesc = tool?.descriptionText.trim().toLowerCase();

    if (normalizedDesc) {
      const firstTool = seenDescriptions.get(normalizedDesc);
      if (firstTool) {
        findings.push({
          id: `dup-desc-${attr.name}-${idx}`,
          severity: 'warn',
          rule: 'schema.duplicate-description',
          toolName: attr.name,
          message: `Matches description already used by "${firstTool}".`,
          estimatedTokenImpact: attr.descriptionTokens,
        });
      } else {
        seenDescriptions.set(normalizedDesc, attr.name);
      }
    }

    if (attr.totalTokens > 250) {
      findings.push({
        id: `oversized-${attr.name}-${idx}`,
        severity: 'warn',
        rule: 'tool.oversized-definition',
        toolName: attr.name,
        message: `Tool uses ${attr.totalTokens} tokens (> 250 threshold).`,
        estimatedTokenImpact: Math.max(0, attr.totalTokens - 250),
      });
    }

    const depth = measureNestingDepth(tool?.schemaValue);
    if (depth > 4) {
      const impact = Math.min(
        attr.schemaTokens,
        countTokens(JSON.stringify(tool?.schemaValue ?? {}), tokenizer)
      );
      findings.push({
        id: `nesting-${attr.name}-${idx}`,
        severity: 'info',
        rule: 'schema.deep-nesting',
        toolName: attr.name,
        message: `Schema nesting depth is ${depth} (> 4). Flatten if possible.`,
        estimatedTokenImpact: Math.round(impact * 0.15),
      });
    }

    const undocumented = countUndocumentedNestedProps(tool?.schemaValue);
    if (undocumented >= 3) {
      findings.push({
        id: `undoc-${attr.name}-${idx}`,
        severity: 'info',
        rule: 'schema.undocumented-properties',
        toolName: attr.name,
        message: `${undocumented} nested properties lack descriptions (good for brevity, verify model accuracy).`,
        estimatedTokenImpact: 0,
      });
    }
  });

  return findings;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const startedAt = performance.now();
  const requestData: unknown = event.data;
  const id =
    isPlainObject(requestData) && typeof requestData.id === 'number'
      ? requestData.id
      : 0;

  try {
    if (
      !isPlainObject(requestData) ||
      typeof requestData.rawJson !== 'string'
    ) {
      throw new Error('Invalid tokenizer worker request: rawJson is required.');
    }

    const rawJson = requestData.rawJson;
    const encoding = requestData.encoding;
    const payloadMode: PayloadMode =
      requestData.payloadMode === 'auto' ||
      requestData.payloadMode === 'definitions' ||
      requestData.payloadMode === 'runtime'
        ? requestData.payloadMode
        : 'auto';
    const parsed = JSON.parse(rawJson);
    const minifiedOuterJson = JSON.stringify(parsed);
    const tokenizerInitialization = await getTokenizer(encoding);
    const tokenizer = tokenizerInitialization.tokenizer;
    const isRuntime =
      payloadMode === 'runtime' ||
      (payloadMode === 'auto' &&
        hasRuntimePayload(parsed) &&
        !hasDefinitionPayload(parsed));
    const runtimeExtraction = isRuntime ? extractRuntimeTools(parsed) : null;
    const definitionExtraction = isRuntime ? null : extractTools(parsed);
    const format: PayloadFormat = isRuntime
      ? 'mcp_tool_call_result'
      : definitionExtraction?.format ?? 'raw_json';
    const tools = runtimeExtraction
      ? runtimeExtraction.tools
      : definitionExtraction?.tools ?? [];

    const payloadCategoryTotals: Record<TokenCategory, number> = {
      tool_descriptions: 0,
      param_descriptions: 0,
      enums: 0,
      names_and_keys: 0,
      structure_overhead: 0,
    };

    const rawAttributions: ToolAttribution[] = tools.map((tool) => {
      const serializedTool = JSON.stringify(tool.rawTool) ?? '';
      const totalTokens = countTokens(serializedTool, tokenizer);
      const totalBytes = byteLength(serializedTool);

      const serializedDesc = JSON.stringify(tool.descriptionText) ?? '""';
      const descriptionTokens =
        isRuntime && !tool.descriptionText
          ? 0
          : countTokens(serializedDesc, tokenizer);
      const serializedSchema = JSON.stringify(tool.schemaValue) ?? '{}';
      const schemaTokens = countTokens(serializedSchema, tokenizer);
      const overheadTokens = Math.max(
        0,
        totalTokens - descriptionTokens - schemaTokens
      );

      const fields: FieldBreakdown[] = [];
      collectLeafFields(
        tool.rawTool,
        tool.name,
        tokenizer,
        fields,
        payloadCategoryTotals
      );
      fields.sort((a, b) => b.tokens - a.tokens);

      return {
        name: tool.name,
        totalTokens,
        totalBytes,
        descriptionTokens,
        schemaTokens,
        overheadTokens,
        sharePct: 0,
        fields: fields.slice(0, 25),
      };
    });

    const attributionTokens = rawAttributions.reduce(
      (sum, item) => sum + item.totalTokens,
      0
    );
    const totalTokens = isRuntime
      ? countTokens(rawJson, tokenizer)
      : attributionTokens;
    const attributions = rawAttributions
      .map((item) => ({
        ...item,
        sharePct:
          attributionTokens > 0
            ? Math.round((item.totalTokens / attributionTokens) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.totalTokens - a.totalTokens);

    const categorySum = Object.values(payloadCategoryTotals).reduce(
      (sum, v) => sum + v,
      0
    );

    const categoryBreakdown: CategoryBreakdown[] = (
      Object.keys(payloadCategoryTotals) as TokenCategory[]
    )
      .map((category) => ({
        category,
        label: CATEGORY_LABELS[category],
        tokens: payloadCategoryTotals[category],
        sharePct:
          categorySum > 0
            ? Math.round((payloadCategoryTotals[category] / categorySum) * 1000) /
              10
            : 0,
      }))
      .sort((a, b) => b.tokens - a.tokens);

    const minifiedTokens = countTokens(minifiedOuterJson, tokenizer);
    const rawBytes = byteLength(rawJson);
    const minifiedBytes = byteLength(minifiedOuterJson);
    const rawTokens = countTokens(rawJson, tokenizer);
    const verifiedOuterWhitespaceDelta = Math.max(
      0,
      rawTokens - minifiedTokens
    );
    const runtimeLint = runtimeExtraction
      ? buildRuntimeLintFindings(runtimeExtraction, tokenizer, totalTokens)
      : null;
    const lintFindings = runtimeLint
      ? runtimeLint.findings
      : buildLintFindings(attributions, tools, tokenizer);

    const result: AnalysisResult = {
      format,
      mode: isRuntime ? 'runtime' : 'definitions',
      ...(runtimeExtraction && runtimeLint
        ? {
            runtimeSummary: {
              contentItemCount: runtimeExtraction.contentItemCount,
              repeatedRowArrays: runtimeLint.repeatedRowArrays,
              inlineBlobCount: runtimeLint.inlineBlobCount,
              estimatedPaginationSavingsTokens:
                runtimeLint.estimatedPaginationSavingsTokens,
              ...(runtimeLint.largestUniformRowArray
                ? {
                    largestUniformRowArray:
                      runtimeLint.largestUniformRowArray,
                  }
                : {}),
            },
          }
        : {}),
      encoding: tokenizerInitialization.resultEncoding,
      toolCount: tools.length,
      totalTokens,
      rawPayloadTokens: rawTokens,
      totalBytes: rawBytes,
      payloadBytes: rawBytes,
      minifiedTokens,
      minifiedBytes,
      whitespaceSavingsTokens: verifiedOuterWhitespaceDelta,
      verifiedOuterWhitespaceDelta,
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      tools: attributions,
      categoryBreakdown,
      lintFindings,
    };

    const response: WorkerResponse = {
      type: 'analysis-result',
      id,
      ok: true,
      result,
    };
    self.postMessage(response);
  } catch (err) {
    console.error('[tokenizer.worker]', err);
    const message =
      err instanceof Error ? err.message : 'Failed to parse or tokenize JSON.';
    const response: WorkerResponse = {
      type: 'analysis-result',
      id,
      ok: false,
      error: message,
    };
    self.postMessage(response);
  }
};

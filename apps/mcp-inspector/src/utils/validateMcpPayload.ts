import {
  formatJsonErrorHint,
  type JsonErrorHint,
} from './jsonErrorHint.ts';

export interface EmbeddedJsonWarning {
  path: string;
  error: JsonErrorHint;
}

export type McpPayloadValidation =
  | {
      parsed: unknown;
      outerError: null;
      rawErrorMessage?: never;
      structuralWarnings: string[];
      embeddedWarnings: EmbeddedJsonWarning[];
    }
  | {
      parsed?: never;
      outerError: JsonErrorHint;
      rawErrorMessage: string;
      structuralWarnings: [];
      embeddedWarnings: [];
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectStructuralWarnings(parsed: unknown): string[] {
  if (!isRecord(parsed)) {
    return [
      Array.isArray(parsed)
        ? 'Expected a JSON-RPC object envelope; top-level arrays are treated as content lists.'
        : 'Expected a JSON object at the payload root.',
    ];
  }

  const warnings: string[] = [];
  if ('jsonrpc' in parsed && parsed.jsonrpc !== '2.0') {
    warnings.push('The JSON-RPC version should be "2.0".');
  }

  const result = 'result' in parsed ? parsed.result : undefined;
  if (result !== undefined && !isRecord(result)) {
    warnings.push('The JSON-RPC result should be an object.');
  }

  const resultRecord = isRecord(result) ? result : null;
  const toolArrays = [
    { path: 'tools', value: parsed.tools },
    { path: 'result.tools', value: resultRecord?.tools },
  ];
  for (const candidate of toolArrays) {
    if (candidate.value !== undefined && !Array.isArray(candidate.value)) {
      warnings.push(`${candidate.path} should be an array.`);
    }
  }

  const contentArrays = [
    { path: 'content', value: parsed.content },
    { path: 'result.content', value: resultRecord?.content },
  ];
  for (const candidate of contentArrays) {
    if (candidate.value !== undefined && !Array.isArray(candidate.value)) {
      warnings.push(`${candidate.path} should be an array.`);
      continue;
    }
    if (!Array.isArray(candidate.value)) continue;

    candidate.value.forEach((item, index) => {
      if (!isRecord(item)) {
        warnings.push(`${candidate.path}[${index}] should be an object.`);
      } else if ('text' in item && typeof item.text !== 'string') {
        warnings.push(`${candidate.path}[${index}].text should be a string.`);
      }
    });
  }

  const hasRecognizedPayload =
    'result' in parsed ||
    'tools' in parsed ||
    'functions' in parsed ||
    'content' in parsed ||
    'error' in parsed ||
    (resultRecord !== null &&
      ('tools' in resultRecord || 'content' in resultRecord));
  if (!hasRecognizedPayload) {
    warnings.push(
      'No result, tools, or content field was found; analysis may be limited.'
    );
  } else if (
    resultRecord &&
    !('tools' in resultRecord) &&
    !('content' in resultRecord) &&
    !('tools' in parsed) &&
    !('content' in parsed) &&
    !('error' in parsed)
  ) {
    warnings.push('The result contains neither a tools nor a content array.');
  }

  return warnings;
}

function collectEmbeddedWarnings(parsed: unknown): EmbeddedJsonWarning[] {
  if (Array.isArray(parsed)) {
    return collectContentWarnings(parsed);
  }
  if (!isRecord(parsed)) return [];

  const result = isRecord(parsed.result) ? parsed.result : null;
  const content = Array.isArray(result?.content)
    ? result.content
    : Array.isArray(parsed.content)
      ? parsed.content
      : [];
  return collectContentWarnings(content);
}

function collectContentWarnings(content: unknown[]): EmbeddedJsonWarning[] {
  const warnings: EmbeddedJsonWarning[] = [];

  content.forEach((item, index) => {
    if (!isRecord(item) || typeof item.text !== 'string') return;
    const source = item.text.trim();
    if (!source.startsWith('{') && !source.startsWith('[')) return;

    try {
      JSON.parse(source);
    } catch (error) {
      const rawMessage =
        error instanceof SyntaxError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Invalid JSON';
      warnings.push({
        path: `content[${index}].text`,
        error: formatJsonErrorHint(rawMessage, source),
      });
    }
  });

  return warnings;
}

export function validateMcpPayload(rawJson: string): McpPayloadValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson) as unknown;
  } catch (error) {
    const rawErrorMessage =
      error instanceof SyntaxError
        ? error.message
        : error instanceof Error
          ? error.message
          : 'Invalid JSON';
    return {
      outerError: formatJsonErrorHint(rawErrorMessage, rawJson),
      rawErrorMessage,
      structuralWarnings: [],
      embeddedWarnings: [],
    };
  }

  return {
    parsed,
    outerError: null,
    structuralWarnings: collectStructuralWarnings(parsed),
    embeddedWarnings: collectEmbeddedWarnings(parsed),
  };
}

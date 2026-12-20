import type { LintFinding, ToolAttribution } from '../types/payload';
import type { NormalizedTool } from '../parsers/normalizeTools';

export interface LintInput {
  tools: NormalizedTool[];
  attributions: ToolAttribution[];
  rawBytes: number;
  minifiedBytes: number;
  whitespaceSavingsTokens: number;
}

const TOOL_TOKEN_WARN = 250;
const DESC_TOKEN_WARN = 100;
const MAX_SCHEMA_DEPTH = 4;

function getMaxDepth(value: unknown, depth = 0): number {
  if (!value || typeof value !== 'object') return depth;
  const children = Array.isArray(value) ? value : Object.values(value);
  if (children.length === 0) return depth;
  return Math.max(...children.map((child) => getMaxDepth(child, depth + 1)));
}

function countMissingPropertyDescriptions(schema: unknown): number {
  if (!schema || typeof schema !== 'object') return 0;
  const obj = schema as Record<string, unknown>;
  let missing = 0;

  if (obj.properties && typeof obj.properties === 'object') {
    for (const prop of Object.values(obj.properties as Record<string, unknown>)) {
      if (prop && typeof prop === 'object') {
        const p = prop as Record<string, unknown>;
        if (typeof p.description !== 'string' || p.description.trim().length === 0) {
          missing += 1;
        }
        missing += countMissingPropertyDescriptions(p);
      }
    }
  }

  if (obj.items) {
    missing += countMissingPropertyDescriptions(obj.items);
  }

  return missing;
}

export function runDeterministicLintRules(input: LintInput): LintFinding[] {
  const findings: LintFinding[] = [];
  const attributionByName = new Map(input.attributions.map((t) => [t.name, t]));

  // 1. Payload-level formatting bloat
  if (input.whitespaceSavingsTokens >= 25) {
    findings.push({
      id: 'whitespace-bloat',
      rule: 'formatting.whitespace-bloat',
      severity: 'info',
      message: `Outer JSON whitespace adds ${input.whitespaceSavingsTokens} measured tokens (${Math.max(
        0,
        input.rawBytes - input.minifiedBytes
      )} bytes). Embedded content[].text strings are unchanged by minification.`,
      estimatedTokenImpact: input.whitespaceSavingsTokens,
    });
  }

  // 2. Duplicate descriptions across tools
  const seenDescriptions = new Map<string, string>();
  for (const tool of input.tools) {
    const normalizedDesc = tool.descriptionText.trim().toLowerCase();
    if (normalizedDesc.length < 20) continue;
    const prevTool = seenDescriptions.get(normalizedDesc);
    if (prevTool) {
      const descTokens = attributionByName.get(tool.name)?.descriptionTokens ?? 0;
      findings.push({
        id: `dup-desc-${tool.name}`,
        rule: 'schema.duplicate-description',
        severity: 'warn',
        toolName: tool.name,
        message: `Description duplicates "${prevTool}". Consider extracting shared guidance.`,
        estimatedTokenImpact: descTokens,
      });
    } else {
      seenDescriptions.set(normalizedDesc, tool.name);
    }
  }

  // 3. Per-tool rules
  for (const tool of input.tools) {
    const attr = attributionByName.get(tool.name);
    if (!attr) continue;

    if (attr.totalTokens > TOOL_TOKEN_WARN) {
      findings.push({
        id: `tool-size-${tool.name}`,
        rule: 'tool.oversized-definition',
        severity: 'warn',
        toolName: tool.name,
        message: `Tool uses ${attr.totalTokens} tokens (> ${TOOL_TOKEN_WARN} threshold).`,
        estimatedTokenImpact: attr.totalTokens - TOOL_TOKEN_WARN,
      });
    }

    if (attr.descriptionTokens > DESC_TOKEN_WARN) {
      findings.push({
        id: `desc-size-${tool.name}`,
        rule: 'description.too-verbose',
        severity: 'warn',
        toolName: tool.name,
        path: `${tool.name}.description`,
        message: `Description uses ${attr.descriptionTokens} tokens (> ${DESC_TOKEN_WARN}). Trim non-essential prose.`,
        estimatedTokenImpact: attr.descriptionTokens - DESC_TOKEN_WARN,
      });
    }

    const depth = getMaxDepth(tool.schemaValue);
    if (depth > MAX_SCHEMA_DEPTH) {
      findings.push({
        id: `depth-${tool.name}`,
        rule: 'schema.deep-nesting',
        severity: 'info',
        toolName: tool.name,
        path: `${tool.name}.inputSchema`,
        message: `Schema nesting depth is ${depth} (> ${MAX_SCHEMA_DEPTH}). Flatten if possible.`,
        estimatedTokenImpact: Math.round(attr.schemaTokens * 0.15),
      });
    }

    const missingDescCount = countMissingPropertyDescriptions(tool.schemaValue);
    if (missingDescCount >= 4) {
      findings.push({
        id: `undoc-props-${tool.name}`,
        rule: 'schema.undocumented-properties',
        severity: 'info',
        toolName: tool.name,
        path: `${tool.name}.inputSchema.properties`,
        message: `${missingDescCount} nested properties lack descriptions (good for brevity, verify model accuracy).`,
        estimatedTokenImpact: 0,
      });
    }
  }

  return findings.sort((a, b) => b.estimatedTokenImpact - a.estimatedTokenImpact);
}

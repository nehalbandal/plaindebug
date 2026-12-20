import type {
  ActionableFixSpec,
  FixEffortTier,
} from '../types/payload';

export interface BuildFixSpecInput {
  id: string;
  title: string;
  rule: string;
  target: string;
  toolName?: string;
  message?: string;
  estimatedTokensSaved: number;
  monthlySavingsUsd: number;
  isWhitespace?: boolean;
  confidence?: ActionableFixSpec['confidence'];
}

export interface BuildOptimizationPromptInput {
  mode: 'definitions' | 'runtime';
  selectedFixes: ActionableFixSpec[];
  presetLabel: string;
  cacheHitRatio: number;
  pricingModeLabel: 'cached' | 'uncached';
}

export function hasOverlappingTargets(
  fixes: readonly Pick<ActionableFixSpec, 'target'>[]
): boolean {
  const targets = new Set<string>();
  for (const fix of fixes) {
    if (targets.has(fix.target)) return true;
    targets.add(fix.target);
  }
  return false;
}

const effortLabels: Record<FixEffortTier, string> = {
  zero_risk: 'Semantics-preserving',
  schema_pr: 'Schema PR',
  contract_change: 'Contract change',
};

function classifyEffort(input: BuildFixSpecInput): FixEffortTier {
  if (input.isWhitespace || input.rule.startsWith('formatting.')) {
    return 'zero_risk';
  }
  if (input.rule === 'schema.deep-nesting') {
    return 'contract_change';
  }
  if (input.rule.startsWith('runtime.')) {
    return 'contract_change';
  }
  return 'schema_pr';
}

function buildFixSummary(input: BuildFixSpecInput): string {
  switch (input.rule) {
    case 'formatting.whitespace-bloat':
      return 'Pretty-printed JSON adds whitespace; minify the envelope without changing its meaning.';
    case 'schema.duplicate-description':
      return 'Tool descriptions repeat shared guidance; consolidate it into reusable documentation.';
    case 'description.too-verbose':
      return 'A verbose description adds tokens; keep only essential trigger conditions and constraints.';
    case 'schema.deep-nesting':
      return 'Deeply nested inputs increase schema complexity; preserve the public contract unless consumers change together.';
    case 'schema.undocumented-properties':
      return 'Some properties lack descriptions; add concise guidance only where it improves model accuracy.';
    case 'tool.oversized-definition':
      return 'This tool definition is large; consider progressive disclosure while preserving its contract.';
    case 'runtime.unpaginated-array':
      return 'Large arrays return too many rows; paginate results and project only required fields.';
    case 'runtime.inline-blob':
      return 'Inline binary data inflates the response; return an MCP resource URI or handle.';
    case 'runtime.oversized-text-blob':
      return 'Large text fields inflate the response; truncate, paginate, or return a resource URI.';
    case 'runtime.repeated-keys':
      return 'Repeated fields inflate the response; project only needed fields and preserve consumer compatibility.';
    default:
      return input.message ?? input.title;
  }
}

export function buildFixSpec(
  input: BuildFixSpecInput
): ActionableFixSpec {
  const effortTier = classifyEffort(input);
  const toolName = input.toolName ?? input.target;
  const quotedTool = `"${toolName}"`;
  const quotedTarget = `"${input.target}"`;
  let specText: string;

  if (effortTier === 'zero_risk') {
    specText = `Minify outer JSON envelope (-${input.estimatedTokensSaved} tok); keep inner content[].text JSON escapes intact unless re-encoded.`;
  } else {
    switch (input.rule) {
      case 'schema.duplicate-description': {
        const firstToolName = input.message?.match(
          /(?:already used by|duplicates)\s+"([^"]+)"/i
        )?.[1];
        specText = firstToolName
          ? `Deduplicate tool description for ${quotedTool} against "${firstToolName}" into shared docs/enum.`
          : `Deduplicate tool description for ${quotedTool} into shared docs/enum.`;
        break;
      }
      case 'schema.deep-nesting': {
        specText = 'Investigate schema compression opportunities without changing the public input contract. Only flatten nesting if consumers are updated together; note that $ref extraction may not reduce model-facing tokens.';
        break;
      }
      case 'schema.undocumented-properties':
        specText = `Add concise descriptions only where they improve model accuracy in ${quotedTarget}.`;
        break;
      case 'description.too-verbose':
        specText = `Trim the description for ${quotedTarget} to essential trigger conditions and constraints.`;
        break;
      case 'tool.oversized-definition':
        specText = `Split or scope ${quotedTool} with progressive disclosure while preserving its existing contract.`;
        break;
      case 'runtime.unpaginated-array':
        specText = `Add limit/cursor pagination to ${quotedTarget} and project only required fields.`;
        break;
      case 'runtime.inline-blob':
        specText = `Move base64/binary payload out of ${quotedTarget} to an MCP resource URI or out-of-band handle.`;
        break;
      case 'runtime.oversized-text-blob':
        specText = `Truncate or paginate oversized text at ${quotedTarget}, or return an out-of-band resource URI.`;
        break;
      case 'runtime.repeated-keys':
        specText = `Project only required fields from ${quotedTarget}; use compact/columnar output only if consumers support it.`;
        break;
      default:
        specText = input.title;
    }
  }

  const confidence =
    input.confidence ??
    (input.isWhitespace
      ? 'high'
      : input.rule === 'description.too-verbose' ||
          input.rule.startsWith('runtime.')
        ? 'low'
        : 'medium');

  return {
    id: input.id,
    title: input.title,
    summary: buildFixSummary(input),
    target: input.target,
    effortTier,
    effortLabel: effortLabels[effortTier],
    confidence,
    confidenceLabel:
      confidence === 'high'
        ? 'High · measured'
        : confidence === 'low'
          ? 'Low · heuristic / untested'
          : 'Medium · estimated',
    estimatedTokensSaved: input.estimatedTokensSaved,
    monthlySavingsUsd: input.monthlySavingsUsd,
    specText,
  };
}

export function buildOptimizationPrompt({
  mode,
  selectedFixes,
  presetLabel,
  cacheHitRatio,
}: BuildOptimizationPromptInput): string {
  const totalTokensSaved = selectedFixes.reduce(
    (total, fix) => total + fix.estimatedTokensSaved,
    0
  );
  const totalMonthlySavingsUsd = selectedFixes.reduce(
    (total, fix) => total + fix.monthlySavingsUsd,
    0
  );
  const payloadLabel =
    mode === 'runtime' ? 'tools/call response' : 'tools/list schema';
  const lines = [
    `Optimize this MCP ${payloadLabel} for estimated savings (~${Math.round(totalTokensSaved).toLocaleString('en-US')} tok/turn, ~$${totalMonthlySavingsUsd.toFixed(2)}/mo modeled) at ${presetLabel}, ${Math.round(cacheHitRatio)}% cache hit.`,
    '',
    'Please apply these prioritized improvements to my MCP server code without breaking existing consumers unless noted:',
    '',
  ];

  selectedFixes.forEach((fix, index) => {
    lines.push(
      `${index + 1}. [${fix.effortLabel}] \`${fix.id}\` (${fix.target}) — Est. -${Math.round(fix.estimatedTokensSaved).toLocaleString('en-US')} tok (~$${fix.monthlySavingsUsd.toFixed(2)}/mo)`,
      `   - Action: ${fix.specText}`,
      ''
    );
  });

  lines.push(
    'Constraints:',
    '- Verify tool-selection accuracy before trimming any `*.description` field.',
    '- Keep backward compatibility for any item marked [Contract change] unless I approve a breaking change.',
    '- Confirm existing consumers are not broken before flattening nested objects or changing input contracts.',
    '- Test representative prompts after editing any tool or parameter description to verify tool-selection accuracy.'
  );

  return lines.join('\n');
}

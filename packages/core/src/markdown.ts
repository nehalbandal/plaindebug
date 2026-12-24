import { estimateTokens } from './analysis.ts';
import { redactText } from './redaction.ts';
import type { ChangeCategory, DiffChange, JsonValue } from './types.ts';

export interface MarkdownSummaryOptions {
  oldValue?: JsonValue;
  newValue?: JsonValue;
  redactionCount: number;
  includePii?: boolean;
}

const categoryLabel: Record<ChangeCategory, string> = {
  breaking: 'Breaking',
  additive: 'Additive',
  metadata: 'Metadata',
};

export function formatMarkdownSummary(
  changes: readonly DiffChange[],
  options: MarkdownSummaryOptions,
): string {
  const oldTokens = options.oldValue === undefined ? undefined : estimateTokens(options.oldValue);
  const newTokens = options.newValue === undefined ? undefined : estimateTokens(options.newValue);
  const delta = oldTokens === undefined || newTokens === undefined
    ? 'Unavailable (invalid JSON)'
    : `${newTokens - oldTokens >= 0 ? '+' : ''}${newTokens - oldTokens} tokens (${oldTokens} → ${newTokens})`;
  const rows = changes.length
    ? changes.map((change) => `| ${categoryLabel[change.category]} | \`${change.path}\` | ${change.title} |`)
    : ['| — | — | No semantic changes detected |'];
  const markdown = [
    '## Schema diff summary',
    '',
    `**Approx. token delta:** ${delta}`,
    `**Sensitive values redacted from JSON exports:** ${options.redactionCount}`,
    '',
    '| Category | Path | Change |',
    '| --- | --- | --- |',
    ...rows,
    '',
    '---',
    '*Generated locally (zero uploads) with [agent-devtools](https://agent-devtools.nihalbandal9.workers.dev/schema-diff/)*',
  ].join('\n');

  return redactText(markdown, { includePii: options.includePii ?? true }).value;
}

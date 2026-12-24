import { redactText } from './redaction.ts';
import type { ChangeCategory, DiffChange } from './types.ts';

export interface MarkdownSummaryOptions {
  redactionCount: number;
  includePii?: boolean;
}

const categoryLabel: Record<ChangeCategory, string> = {
  breaking: 'Breaking',
  additive: 'Additive',
  metadata: 'Metadata',
};
const categoryOrder: Record<ChangeCategory, number> = {
  breaking: 0,
  additive: 1,
  metadata: 2,
};

export function formatMarkdownSummary(
  changes: readonly DiffChange[],
  options: MarkdownSummaryOptions,
): string {
  const sortedChanges = [...changes].sort(
    (left, right) => categoryOrder[left.category] - categoryOrder[right.category],
  );
  const rows = sortedChanges.length
    ? sortedChanges.map((change) => `| ${categoryLabel[change.category]} | \`${change.path}\` | ${change.title} |`)
    : ['| — | — | No semantic changes detected |'];
  const markdown = [
    '## Schema diff summary',
    '',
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

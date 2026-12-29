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

// Names and values come from the compared files, so they must not end a row or act as
// Markdown. Text is redacted first, because escaping would change what a secret looks like.
function cellText(value: string, includePii: boolean): string {
  return redactText(value, { includePii }).value.replace(/[\r\n]+/g, ' ');
}

// Escapes only what would change the table or the text, so that names stay readable.
const plainCell = (text: string) =>
  text.replace(/[\\|`*~<]|\](?=[([])|(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g, '\\$&');

// A code span is closed by a run of backticks as long as the one that opened it.
function codeCell(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = longest ? ' ' : '';
  return `${fence}${pad}${text.replace(/\|/g, '\\|')}${pad}${fence}`;
}

export function formatMarkdownSummary(
  changes: readonly DiffChange[],
  options: MarkdownSummaryOptions,
): string {
  const sortedChanges = [...changes].sort(
    (left, right) => categoryOrder[left.category] - categoryOrder[right.category],
  );
  const includePii = options.includePii ?? true;
  const rows = sortedChanges.length
    ? sortedChanges.map((change) => {
      const path = codeCell(cellText(change.path, includePii));
      const title = plainCell(cellText(change.title, includePii));
      return `| ${categoryLabel[change.category]} | ${path} | ${title} |`;
    })
    : ['| — | — | No semantic changes detected |'];
  return [
    '## Schema diff summary',
    '',
    `**Sensitive values redacted from JSON exports:** ${options.redactionCount}`,
    '',
    '| Category | Path | Change |',
    '| --- | --- | --- |',
    ...rows,
    '',
    '---',
    '*Generated locally (zero uploads) with [PlainDebug](https://plaindebug.com/schema-diff/)*',
  ].join('\n');
}

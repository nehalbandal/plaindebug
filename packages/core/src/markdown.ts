import { explainChange } from './explain.ts';
import { revealHidden } from './hidden.ts';
import { redactChange, redactText } from './redaction.ts';
import type { ChangeCategory, DiffChange, HiddenCharacters, McpVersion, ProviderWarning, ToolListSide } from './types.ts';

export interface MarkdownSummaryOptions {
  /** Left out of the report when there is no JSON export for it to describe. */
  redactionCount?: number;
  includePii?: boolean;
  hiddenCharacters?: readonly HiddenCharacters[];
  providerWarnings?: readonly ProviderWarning[];
  /** The version the changes were judged for. Named in the report unless it is the default. */
  mcpVersion?: McpVersion;
  /** Set when the files were judged as response schemas. */
  responseSchema?: boolean;
  /** Set when `findSchemaRole` gives `other`: the report then warns about its own verdicts. */
  isUnrecognized?: boolean;
  incompleteLists?: readonly ToolListSide[];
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
  return revealHidden(redactText(value, { includePii }).value).replace(/[\r\n]+/g, ' ');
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

const maxFindingsShown = 5;

// Leaves out what the characters spell: a pull request comment may be read by an AI reviewer,
// which could follow it.
function hiddenSection(findings: readonly HiddenCharacters[], includePii: boolean): string[] {
  if (!findings.length) return [];
  const rows = findings.slice(0, maxFindingsShown).map(({ path, characters, codes, message, isNew }) => {
    const what = characters.map(({ kind, count }) => `${kind} ×${count}`).join(', ');
    const shownCodes = codes.slice(0, 3).join(', ') + (codes.length > 3 ? ', …' : '');
    const where = codeCell(cellText(path, includePii));
    return `| ${where}${isNew ? ' (new)' : ''} | ${what} (${shownCodes})${message ? '. **They spell a hidden message**' : ''} |`;
  });
  const hidden = findings.length - rows.length;
  return [
    '### Hidden characters',
    '',
    'These texts contain characters that people cannot see but an AI still reads. They can hide instructions, or be left over from copying. This does not fail the check.',
    '',
    '| Where | Found |',
    '| --- | --- |',
    ...rows,
    ...(hidden > 0 ? [`| and ${hidden} more | |`] : []),
    '',
  ];
}

function providerSection(warnings: readonly ProviderWarning[], includePii: boolean): string[] {
  if (!warnings.length) return [];
  const rows = warnings.map(({ providers, problem, fix, sources, basis, findings }) => {
    const shown = findings.slice(0, maxFindingsShown).map(({ tool, detail, isNew }) => {
      const name = tool === undefined ? '' : codeCell(cellText(tool, includePii));
      const extra = detail === undefined ? '' : plainCell(cellText(detail, includePii));
      const text = name && extra ? `${name} (${extra})` : name || extra;
      return isNew ? `${text} (new)` : text;
    });
    const hidden = findings.length - shown.length;
    const where = shown.join(', ') + (hidden > 0 ? ` and ${hidden} more` : '');
    const evidence = sources.map((source, index) => `[${index + 1}](${source})`).join(', ');
    return `| ${providers.join(', ')} | ${plainCell(problem)} (${basis === 'documented' ? 'official docs' : 'error reports'}: ${evidence}) | ${plainCell(fix)} | ${where} |`;
  });
  return [
    '### Provider warnings',
    '',
    'One refused tool can make a provider reject the whole request. These warnings do not fail the check: they come from official docs and published error reports, not from calling the providers.',
    '',
    '| Likely to refuse | Problem | Fix | Tools |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
  ];
}

// Above the changes, because it says how far to trust them.
function incompleteNote(sides: readonly ToolListSide[]): string[] {
  if (!sides.length) return [];
  const which = sides.length === 2 ? 'Both tool lists are' : `The ${sides[0]} tool list is`;
  return [
    `> **${which} incomplete.** \`nextCursor\` means that the server has more tools on another page, so changes can be missing or wrong here. Save every page into one list and compare again. This does not fail the check.`,
    '',
  ];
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
    ? sortedChanges.map(redactChange).map((change) => {
      const path = codeCell(cellText(change.path, includePii));
      const title = plainCell(cellText(change.title, includePii));
      return `| ${categoryLabel[change.category]} | ${path} | ${title} | ${explainChange(change)} |`;
    })
    : ['| — | — | No semantic changes detected | — |'];
  return [
    '## Schema diff summary',
    '',
    ...(options.redactionCount === undefined
      ? []
      : [`**Sensitive values redacted from JSON exports:** ${options.redactionCount}`, '']),
    ...(options.mcpVersion === '2026-07-28'
      ? ['**Checked for:** apps that support MCP 2026-07-28 or newer. Older apps may refuse these tools.', '']
      : []),
    ...(options.responseSchema
      ? ['**Judged as:** a response schema, the shape that an AI must answer in.', '']
      : []),
    ...(options.isUnrecognized
      ? ['> **We do not recognise this format, so the verdicts can be wrong.**', '']
      : []),
    ...incompleteNote(options.incompleteLists ?? []),
    '| Category | Path | Change | Why it matters |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    ...hiddenSection(options.hiddenCharacters ?? [], includePii),
    ...providerSection(options.providerWarnings ?? [], includePii),
    '---',
    '*Generated locally (zero uploads) with [PlainDebug](https://plaindebug.com/schema-diff/)*',
  ].join('\n');
}

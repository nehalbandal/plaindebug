import { statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { cleanText, decodeText, type CleanedText } from '@plaindebug/core';
import { fail, messageOf, readBytes, writeOutput } from './io.ts';

const usage = `Usage: plaindebug-diff redact [options] <file|->

Hide secrets and personal data in a log, an AI session file (JSON Lines) or JSON, so that
you can share it. The same value always gets the same label, such as [EMAIL_1]. The cleaned
text goes to stdout, and a report of what was hidden goes to stderr. Your file is not changed.

Options:
  --out <path>     Write the cleaned text to a file, creating parent directories
  --secrets-only   Keep personal data, such as emails, and hide only secrets
  -h, --help       Show this help

Use '-' to read from stdin. It can miss secrets: read the result before you share it.`;

const formatNotes: Record<CleanedText['format'], string> = {
  json: 'read as JSON.',
  jsonl: 'read as JSON Lines.',
  text: 'read as plain text. A secret may be missed when its name is on another line.',
};

const amount = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function parseRedactArgs(args: string[]) {
  try {
    return parseArgs({
      args,
      options: {
        out: { type: 'string' },
        'secrets-only': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    return { error: messageOf(error) };
  }
}

/** Also true for links and for a different spelling of the same path. */
function isSameFile(first: string, second: string): boolean {
  const [a, b] = [first, second].map((path) => statSync(path, { bigint: true, throwIfNoEntry: false }));
  return a !== undefined && b !== undefined && a.dev === b.dev && a.ino === b.ino;
}

/** Says what kind of value was hidden and where, never the value itself. */
function formatReport({ format, hidden, lineCount }: CleanedText, includePii: boolean): string {
  const width = Math.max(...hidden.map(({ category }) => category.length));
  return [
    `${amount(lineCount, 'line')}, ${formatNotes[format]}`,
    ...(hidden.length === 0
      ? ['Found nothing to hide. That does not mean that nothing is there.']
      : ['Hidden:', ...hidden.map(({ category, count, different, lines }) =>
        `  ${category.padEnd(width)}  ${amount(count, 'place')}, ${amount(different, 'different value')}, first on line ${lines.join(', ')}`)]),
    includePii
      ? 'Read it before you share it. Names outside folder paths and street addresses are not hidden.'
      : 'Read it before you share it. Personal data, such as emails and phone numbers, is not hidden.',
  ].join('\n');
}

export function runRedact(args: string[]): number {
  const commandLine = parseRedactArgs(args);
  if ('error' in commandLine) return fail(`${commandLine.error}. Use 'redact --help' for usage.`);
  const { values, positionals } = commandLine;
  if (values.help) {
    process.stdout.write(`${usage}\n`);
    return 0;
  }
  if (positionals.length !== 1) return fail("Expected exactly one file. Use 'redact --help' for usage.");
  if (values.out === '') return fail('--out requires a non-empty path.');

  const [path] = positionals;
  const input = readBytes(path, 'the text');
  if ('error' in input) return fail(input.error);
  if (path !== '-' && values.out !== undefined && isSameFile(path, values.out)) {
    return fail('--out is the file being read. Choose another name, so that you keep the original.');
  }
  const source = decodeText(input.bytes);
  if (source === undefined) return fail(`${path === '-' ? 'stdin' : `'${path}'`} is not text.`);

  const includePii = !values['secrets-only'];
  const cleaned = cleanText(source, { includePii });
  // A JSON document is written anew, without a line end. Other text keeps its own.
  const writeError = writeOutput(cleaned.format === 'json' ? `${cleaned.text}\n` : cleaned.text, values.out);
  if (writeError) return fail(writeError);
  process.stderr.write(`${formatReport(cleaned, includePii)}\n`);
  return 0;
}

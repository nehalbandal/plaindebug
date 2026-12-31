import { cleanHar, isHar } from './har.ts';
import { createLabeler, createLabelRedactor } from './redaction.ts';
import type { CleanedText, HiddenGroup, JsonValue, RedactionOptions } from './types.ts';

const maxLinesListed = 5;
const labelPattern = /\[[A-Z_]+_\d+\]/g;

// JavaScript rounds long whole numbers such as 1234567890123456789, which would change an ID in
// the file. They are read as text with this mark and written back as they were.
const numberMark = '\\u0000n';
const jsonTokenPattern = /"[^"\\]*(?:\\[^][^"\\]*)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

function parse(text: string): JsonValue | undefined {
  try {
    const value: JsonValue = JSON.parse(text);
    if (!/\d{16}/.test(text)) return value;
    return JSON.parse(text.replace(jsonTokenPattern, (token) =>
      /^-?\d{16,}$/.test(token) && !Number.isSafeInteger(Number(token)) ? `"${numberMark}${token}"` : token));
  } catch {
    return undefined;
  }
}

const write = (value: JsonValue, indent?: number) =>
  JSON.stringify(value, null, indent).replace(/"\\u0000n(-?\d{16,})"/g, '$1');

const isContainer = (value: JsonValue | undefined) => value !== null && typeof value === 'object';

/**
 * Hides secrets in a JSON document, a HAR file, a JSON Lines file or a plain text log. The same value always
 * gets the same label, such as `[EMAIL_1]`, so that a reader can still follow it.
 */
export function cleanText(source: string, options: RedactionOptions = { includePii: true }): CleanedText {
  const input = source.replace(/^\uFEFF/, '');
  const { label, issued } = createLabeler((candidate) => input.includes(candidate));
  const redactor = createLabelRedactor(label, options);

  const whole = parse(input);
  if (whole !== undefined && isHar(whole)) {
    return report('har', write(redactor.json(cleanHar(whole, { label, redact: redactor.text })), 2), issued);
  }
  if (whole !== undefined) {
    return report('json', write(redactor.json(whole), 2), issued);
  }

  const parts: string[] = [];
  // Lines that are not JSON are read together, because a private key covers several.
  let plain = '';
  let hasPlain = false;
  const flush = () => {
    if (plain) parts.push(redactor.text(plain));
    plain = '';
  };
  for (const line of input.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const content = line.trim();
    const value = /^[{[]/.test(content) ? parse(content) : undefined;
    if (value === undefined || !isContainer(value)) {
      plain += line;
      hasPlain ||= content !== '';
      continue;
    }
    flush();
    const before = redactor.total();
    const cleaned = redactor.json(value);
    // A line with nothing to hide stays exactly as it was.
    parts.push(redactor.total() === before ? line : line.replace(content, () => write(cleaned)));
  }
  flush();
  return report(hasPlain || !input.trim() ? 'text' : 'jsonl', parts.join(''), issued);
}

// Browsers and Node both have it, but core is built without the types of either.
declare const TextDecoder: new (encoding: string) => { decode(bytes: Uint8Array): string };

/** Decodes a text file, or gives undefined when it is not text. PowerShell saves UTF-16, which starts with a mark. */
export function decodeText(bytes: Uint8Array): string | undefined {
  const isUtf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  const encoding = !isUtf16 ? 'utf-8' : bytes[0] === 0xff ? 'utf-16le' : 'utf-16be';
  const text = new TextDecoder(encoding).decode(bytes);
  // Pictures, archives and databases contain this character. Text does not.
  return text.includes('\0') ? undefined : text;
}

function report(format: CleanedText['format'], text: string, issued: ReturnType<typeof createLabeler>['issued']): CleanedText {
  const groups = new Map<string, HiddenGroup & { labels: Set<string> }>();
  const lines = text.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  lines.forEach((line, index) => {
    for (const [label] of line.matchAll(labelPattern)) {
      const category = issued.get(label);
      if (!category) continue;
      const group = groups.get(category) ?? { category, count: 0, different: 0, lines: [], labels: new Set() };
      groups.set(category, group);
      group.count += 1;
      group.labels.add(label);
      if (group.lines.length < maxLinesListed && !group.lines.includes(index + 1)) group.lines.push(index + 1);
    }
  });
  const hidden = [...groups.values()].map(({ labels, ...group }) => ({ ...group, different: labels.size }));
  return {
    format,
    text,
    lineCount: text ? lines.length : 0,
    count: hidden.reduce((total, { count }) => total + count, 0),
    hidden,
  };
}

import { isToolArray, toolName } from './analysis.ts';
import type { HiddenCharacters, JsonValue } from './types.ts';

// Finds characters that a person cannot see but an AI still reads.
// Before changing what counts, read docs/problems/hidden-characters.md.

// Scripts that need zero-width characters to be written correctly, such as Persian and Hindi.
const joiningLetter = ['Arabic', 'Syriac', 'Nko', 'Mongolian', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya',
  'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Thai', 'Lao', 'Tibetan', 'Myanmar', 'Khmer', 'Balinese', 'Javanese',
].map((script) => `\\p{Script=${script}}`).join('');
const emojiPart = '\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\uFE0F';

// Ordinary uses, matched first so that they are skipped.
const ordinary = [
  // The flags of England, Scotland and Wales spell out their code in tag characters.
  '\\u{1F3F4}\\u{E0067}\\u{E0062}(?:\\u{E0065}\\u{E006E}\\u{E0067}|\\u{E0073}\\u{E0063}\\u{E0074}|\\u{E0077}\\u{E006C}\\u{E0073})\\u{E007F}',
  // One joiner between two emoji makes one emoji, such as a family.
  `(?<=[${emojiPart}])\\u200D(?=\\p{Extended_Pictographic})`,
  `(?<=[${joiningLetter}])[\\u200B-\\u200D]`,
  // One variation selector picks how the character before it looks.
  '(?<=[\\p{Emoji}\\p{S}\\p{P}])[\\uFE0E\\uFE0F]',
  '(?<=[\\p{Script=Han}\\p{Script=Mongolian}\\p{Script=Myanmar}\\p{Sm}])[\\uFE00-\\uFE0D\\u180B-\\u180D\\u{E0100}-\\u{E01EF}]',
].join('|');

const kinds: [name: string, characters: string][] = [
  ['Tag character', '\\u{E0000}-\\u{E007F}'],
  ['Zero-width character', '\\u200B-\\u200D\\u2060\\uFEFF\\u180E'],
  ['Text direction override', '\\u202D\\u202E'],
  ['Text direction mark', '\\u200E\\u200F\\u061C\\u202A-\\u202C\\u2066-\\u2069'],
  ['Variation selector', '\\uFE00-\\uFE0F\\u180B-\\u180D\\u{E0100}-\\u{E01EF}'],
  ['Control character', '\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F'],
  ['Other invisible character', '\\u00AD\\u034F\\u2061-\\u2065\\u206A-\\u206F\\u3164\\uFFA0\\uFFF9-\\uFFFB\\u{1D173}-\\u{1D17A}'],
];
const kindTests = kinds.map(([name, characters]) => [name, new RegExp(`[${characters}]`, 'u')] as const);
const candidates = new RegExp(`${ordinary}|([${kinds.map(([, characters]) => characters).join('')}])`, 'gu');
const rightToLeft = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const directionMark = /[\u200E\u200F\u061C\u202A-\u202C\u2066-\u2069]/;

const codeOf = (character: string) =>
  `U+${(character.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, '0')}`;

function replaceHidden(text: string, replace: (character: string) => string): string {
  // Direction marks belong in Arabic and Hebrew text.
  const allowsMarks = rightToLeft.test(text);
  return text.replace(candidates, (match: string, hidden: string | undefined) =>
    hidden === undefined || (allowsMarks && directionMark.test(hidden)) ? match : replace(hidden));
}

/** Writes hidden characters as visible codes, such as [U+200B]. Ordinary text is unchanged. */
export function revealHidden(text: string): string {
  return replaceHidden(text, (character) => `[${codeOf(character)}]`);
}

type Finding = Omit<HiddenCharacters, 'isNew'>;

function inspect(path: string, text: string): Finding | undefined {
  const found: string[] = [];
  replaceHidden(text, (character) => {
    found.push(character);
    return character;
  });
  if (!found.length) return undefined;
  const counts = new Map<string, number>();
  for (const character of found) {
    const name = (kindTests.find(([, test]) => test.test(character)) as readonly [string, RegExp])[0];
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  // Each tag character stands for one ordinary character, so its message can be read back.
  const message = found
    .map((character) => (character.codePointAt(0) as number) - 0xE0000)
    .filter((code) => code >= 0x20 && code < 0x7F)
    .map((code) => String.fromCharCode(code))
    .join('');
  return {
    path,
    characters: [...counts].map(([kind, count]) => ({ kind, count })),
    codes: [...new Set(found)].map(codeOf).sort(),
    ...(message ? { message } : {}),
    text: revealHidden(text),
  };
}

function findHidden(document: JsonValue): Finding[] {
  const findings: Finding[] = [];
  const check = (path: string[], text: string) => {
    const finding = inspect(path.map(revealHidden).join('.') || '$', text);
    if (finding) findings.push(finding);
  };
  const visit = (value: JsonValue, path: string[]) => {
    if (typeof value === 'string') check(path, value);
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      // Tools are matched by name, as in the diff, so that reordering them is not a change.
      const isTools = isToolArray(path, value, value);
      const base = isTools && !path.length ? ['tools'] : path;
      value.forEach((item, index) => visit(item, [...base, isTools ? toolName(item) as string : `[${index}]`]));
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      check([...path, key], key);
      visit(child, [...path, key]);
    }
  };
  visit(document, []);
  return findings;
}

/** Finds text with characters nobody can see. With a baseline, marks which are new. */
export function checkHiddenCharacters(document: JsonValue, baseline?: JsonValue): HiddenCharacters[] {
  const findings = findHidden(document);
  if (baseline === undefined) return findings;
  // Editing the visible words around an old finding does not make it new.
  const identity = ({ path, characters, codes, message }: Finding) => JSON.stringify([path, characters, codes, message]);
  const known = new Set(findHidden(baseline).map(identity));
  const marked = findings.map((finding) => ({ ...finding, isNew: !known.has(identity(finding)) }));
  return [...marked.filter(({ isNew }) => isNew), ...marked.filter(({ isNew }) => !isNew)];
}

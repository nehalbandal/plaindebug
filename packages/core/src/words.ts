import type { TextPart } from './types.ts';

// A hidden character written as a code, then a word, then a run of spaces, then anything else.
// Chinese, Japanese, Thai and similar scripts have no spaces, so each character counts as a word.
const unspaced = ['Han', 'Hiragana', 'Katakana', 'Thai', 'Lao', 'Khmer', 'Myanmar']
  .map((script) => `\\p{Script=${script}}`).join('');
const tokenPattern = new RegExp(
  `\\[U\\+[0-9A-F]{4,6}\\]|[${unspaced}]\\p{M}*|(?:(?![${unspaced}])[\\p{L}\\p{M}\\p{N}_]|(?<=\\p{L})['’](?=\\p{L}))+|\\s+|[^]`,
  'gu',
);
const isWord = (text: string) => /[\p{L}\p{N}]/u.test(text);

// The table below has one cell for each pair of words. This is about 1,000 changed words a side.
const maxCells = 4_000_000;

function matchTokens(before: string[], after: string[]): TextPart[] {
  if (!before.length || !after.length || before.length * after.length > maxCells) {
    return [
      { kind: 'removed', text: before.join('') },
      { kind: 'added', text: after.join('') },
    ];
  }
  // Each cell holds the length of the longest common sequence of the words that are left.
  const width = after.length + 1;
  const common = new Uint16Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      common[i * width + j] = before[i] === after[j]
        ? common[(i + 1) * width + j + 1] + 1
        : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    }
  }
  const parts: TextPart[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      parts.push({ kind: 'same', text: before[i] });
      i += 1;
      j += 1;
    } else if (j === after.length || (i < before.length && common[(i + 1) * width + j] >= common[i * width + j + 1])) {
      parts.push({ kind: 'removed', text: before[i] });
      i += 1;
    } else {
      parts.push({ kind: 'added', text: after[j] });
      j += 1;
    }
  }
  return parts;
}

// Joins neighbours, so that a rewritten phrase reads as one removal and one addition.
function tidy(parts: TextPart[]): TextPart[] {
  const tidied: TextPart[] = [];
  let same = '';
  let removed = '';
  let added = '';
  const flush = () => {
    if (removed) tidied.push({ kind: 'removed', text: removed });
    if (added) tidied.push({ kind: 'added', text: added });
    removed = '';
    added = '';
  };
  for (const { kind, text } of parts) {
    if (kind === 'same') {
      same += text;
      continue;
    }
    if (same) {
      // A space or comma between two rewritten words is not worth keeping apart.
      if (removed && added && !isWord(same)) {
        removed += same;
        added += same;
      } else {
        flush();
        tidied.push({ kind: 'same', text: same });
      }
      same = '';
    }
    if (kind === 'removed') removed += text;
    else added += text;
  }
  flush();
  if (same) tidied.push({ kind: 'same', text: same });
  return tidied;
}

/**
 * Compares two texts word by word. Joining the `same` and `removed` parts gives `before`,
 * and joining the `same` and `added` parts gives `after`.
 */
export function compareText(before: string, after: string): TextPart[] {
  const oldTokens = before.match(tokenPattern) ?? [];
  const newTokens = after.match(tokenPattern) ?? [];
  let start = 0;
  while (start < oldTokens.length && start < newTokens.length && oldTokens[start] === newTokens[start]) start += 1;
  let end = 0;
  while (
    end < oldTokens.length - start && end < newTokens.length - start
    && oldTokens[oldTokens.length - 1 - end] === newTokens[newTokens.length - 1 - end]
  ) end += 1;

  const parts = tidy([
    { kind: 'same', text: oldTokens.slice(0, start).join('') },
    ...matchTokens(oldTokens.slice(start, oldTokens.length - end), newTokens.slice(start, newTokens.length - end)),
    { kind: 'same', text: oldTokens.slice(oldTokens.length - end).join('') },
  ]);

  // When little is left of the old text, marking single words is harder to read than both texts.
  const words = (tokens: string[]) => tokens.filter(isWord).length;
  const kept = words(parts.filter(({ kind }) => kind === 'same').flatMap(({ text }) => text.match(tokenPattern) ?? []));
  if (before && after && before !== after && kept < Math.min(words(oldTokens), words(newTokens)) / 3) {
    return [{ kind: 'removed', text: before }, { kind: 'added', text: after }];
  }
  return parts;
}

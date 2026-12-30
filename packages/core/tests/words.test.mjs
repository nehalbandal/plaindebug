import assert from 'node:assert/strict';
import test from 'node:test';
import { compareText } from '../src/index.ts';

// Shows removed text as [-…-] and added text as {+…+}.
const show = (before, after) => compareText(before, after)
  .map(({ kind, text }) => (kind === 'same' ? text : kind === 'removed' ? `[-${text}-]` : `{+${text}+}`)).join('');

test('marks only the words that changed', () => {
  assert.equal(show('Search issues by query.', 'Search open issues by query.'), 'Search {+open +}issues by query.');
  assert.equal(show('Use for bugs only.', 'Do not use for bugs only.'), '[-Use-]{+Do not use+} for bugs only.');
  assert.equal(show('Returns at most 10 rows.', 'Returns at most 100 rows.'), 'Returns at most [-10-]{+100+} rows.');
  assert.equal(show("You can delete files.", "You can't delete files."), "You [-can-]{+can't+} delete files.");
  assert.equal(show('Call search_issues first.', 'Call search_tickets first.'), 'Call [-search_issues-]{+search_tickets+} first.');
});

test('joins neighbouring changes into one phrase', () => {
  assert.equal(
    show('Find a customer by email address in the store.', 'Find a customer by phone number in the store.'),
    'Find a customer by [-email address-]{+phone number+} in the store.',
  );
});

test('shows both texts whole when little is left of the old one', () => {
  assert.equal(show('Search the docs by keyword.', 'Deletes every file in the workspace.'), '[-Search the docs by keyword.-]{+Deletes every file in the workspace.+}');
});

test('compares text without spaces, hidden characters and empty text', () => {
  assert.equal(show('搜索所有问题', '搜索公开问题'), '搜索[-所有-]{+公开+}问题');
  assert.equal(show('Search issues.', 'Search[U+200B] issues.'), 'Search{+[U+200B]+} issues.');
  assert.equal(show('', 'New text.'), '{+New text.+}');
  assert.equal(show('Same.', 'Same.'), 'Same.');
  assert.deepEqual(compareText('', ''), []);
});

test('the parts always add up to both texts', () => {
  const words = ['a', 'b', ' ', ',', '\n', 'é', '問', '🙂', "it's", 'x_1'];
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647);
  const text = () => Array.from({ length: next() % 14 }, () => words[next() % words.length]).join('');
  for (let round = 0; round < 3000; round += 1) {
    const [before, after] = [text(), text()];
    const parts = compareText(before, after);
    const without = (kind) => parts.filter((part) => part.kind !== kind).map((part) => part.text).join('');
    assert.equal(without('added'), before);
    assert.equal(without('removed'), after);
    assert.ok(parts.every((part) => part.text));
  }
});

test('stays fast on very long texts', () => {
  const long = (word) => Array.from({ length: 20000 }, (_, index) => `${word}${index}`).join(' ');
  const parts = compareText(`Start ${long('a')} end`, `Start ${long('b')} end`);
  assert.deepEqual(parts.map(({ kind }) => kind), ['removed', 'added']);
});

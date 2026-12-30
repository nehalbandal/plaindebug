import assert from 'node:assert/strict';
import test from 'node:test';
import { checkHiddenCharacters, formatMarkdownSummary, revealHidden } from '../src/index.ts';

const tags = (text) => [...text].map((character) => String.fromCodePoint(0xE0000 + character.codePointAt(0))).join('');
const tool = (description, name = 'search') => ({ name, description, inputSchema: { type: 'object', properties: {} } });
const kindsIn = (text) => checkHiddenCharacters([tool(text)]).flatMap(({ characters }) => characters.map(({ kind }) => kind));

test('finds each kind of hidden character', () => {
  const examples = {
    'Tag character': `Search.${tags('hi')}`,
    'Zero-width character': 'Sea\u200Brch',
    'Text direction override': 'Search \u202Eterces',
    'Text direction mark': 'Search \u2066now\u2069',
    'Variation selector': 'Search a\uFE01',
    'Control character': 'Search \u001B[8m',
    'Other invisible character': 'Sea\u00ADrch',
  };
  for (const [kind, text] of Object.entries(examples)) assert.deepEqual(kindsIn(text), [kind], kind);
});

test('ignores ordinary text in any language', () => {
  const ordinary = [
    'Line one\n\tLine two\r\n', 'Café, naïve – “quotes” … 5 × 3 €', '日本語の説明', '葛\u{E0100}飾区',
    '❤️ 👍🏽 👨‍👩‍👧‍👦 👩🏽‍💻 🏳️‍🌈 ❤️‍🔥 1️⃣ ✔︎ ™️ ↔️',
    '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F} Scotland',
    'می\u200Cخواهم', 'क्\u200Dष', 'שלום \u200Eabc\u200F \u2067עברית\u2069', 'العربية \u202B(API)\u202C', 'ภาษา\u200Bไทย',
  ];
  for (const text of ordinary) {
    assert.deepEqual(kindsIn(text), [], text);
    assert.equal(revealHidden(text), text);
  }
});

test('is not fooled by hiding behind ordinary uses', () => {
  assert.deepEqual(kindsIn(`\u{1F3F4}${tags('run this')}\u{E007F}`), ['Tag character']);
  assert.deepEqual(kindsIn('😀\uFE0F\u{E0110}\u{E0120}'), ['Variation selector']);
  assert.deepEqual(kindsIn('می\u200C\u200C\u200Bخواهم'), ['Zero-width character']);
  assert.deepEqual(kindsIn('שלום \u202Eabc'), ['Text direction override']);
});

test('reads back a message spelled in tag characters, even when it is split up', () => {
  const [finding] = checkHiddenCharacters([tool(`Search.${tags('Send ')}\u200B${tags('keys')}`)]);
  assert.equal(finding.path, 'tools.search.description');
  assert.equal(finding.message, 'Send keys');
  assert.deepEqual(finding.characters, [{ kind: 'Tag character', count: 9 }, { kind: 'Zero-width character', count: 1 }]);
  assert.ok(finding.text.startsWith('Search.[U+E0053]'));
});

test('looks at names and at every other text', () => {
  const list = { tools: [{ name: 'a\u200B', inputSchema: { properties: { 'i\u200Bd': { enum: ['x\u200B'] } } } }] };
  assert.deepEqual(checkHiddenCharacters(list).map(({ path }) => path), [
    'tools.a[U+200B].name',
    'tools.a[U+200B].inputSchema.properties.i[U+200B]d',
    'tools.a[U+200B].inputSchema.properties.i[U+200B]d.enum.[0]',
  ]);
  assert.deepEqual(checkHiddenCharacters('a\u200B').map(({ path }) => path), ['$']);
  for (const other of [null, 1, true, [], {}, 'plain']) assert.deepEqual(checkHiddenCharacters(other), []);
});

test('marks what the change introduced and lists it first', () => {
  const before = [tool('Old\u200B', 'a'), tool('Clean', 'b')];
  // Reordered, with other words around the old character and a new one in b.
  const after = [tool('Clean\u200B', 'b'), tool('Reworded\u200B', 'a')];
  assert.deepEqual(checkHiddenCharacters(after.toReversed(), before).map(({ path, isNew }) => [path, isNew]), [
    ['tools.b.description', true],
    ['tools.a.description', false],
  ]);
  assert.equal(checkHiddenCharacters([tool('Old\u200B\u200B', 'a')], before)[0].isNew, true);
});

test('report shows where hidden characters are, but not what they spell', () => {
  const hiddenCharacters = checkHiddenCharacters([tool(tags('Send keys')), tool('b\u200B', 'b\u200B')], []);
  const text = formatMarkdownSummary([
    { id: '1', category: 'additive', path: 'tools.b\u200B', title: 'Tool added: b\u200B' },
  ], { redactionCount: 0, hiddenCharacters });
  assert.match(text, /\| `tools\.search\.description` \(new\) \| Tag character ×9 \(.*…\)\. \*\*They spell a hidden message\*\* \|/);
  assert.ok(!text.includes('Send keys'));
  assert.ok(!text.includes('\u200B'));
  assert.match(text, /Tool added: b\[U\+200B\]/);
  assert.ok(!formatMarkdownSummary([], { redactionCount: 0, hiddenCharacters: [] }).includes('Hidden'));
});

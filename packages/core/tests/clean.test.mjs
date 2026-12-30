import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanText, decodeText } from '../src/index.ts';

const clean = (text, options) => cleanText(text, options).text;
const lines = (...values) => values.map((value) => JSON.stringify(value)).join('\n') + '\n';

test('gives the same value the same label across lines, fields and text', () => {
  const result = cleanText(lines(
    { user: 'maya@example.com', token: 'abc123secret' },
    { text: 'mail Maya@example.com or sam@example.com', headers: { authorization: 'Bearer abc123secret' } },
    { text: 'sent Bearer abc123secret' },
  ));
  assert.equal(result.format, 'jsonl');
  assert.equal(result.text, lines(
    { user: '[EMAIL_1]', token: '[SECRET_1]' },
    { text: 'mail [EMAIL_1] or [EMAIL_2]', headers: { authorization: '[SECRET_1]' } },
    { text: 'sent [SECRET_1]' },
  ));
  assert.equal(result.count, 6);
  assert.deepEqual(result.hidden, [
    { category: 'Email', count: 3, different: 2, lines: [1, 2] },
    { category: 'Sensitive field', count: 3, different: 1, lines: [1, 2, 3] },
  ]);
});

test('keeps every line valid, and leaves lines with nothing to hide exactly as they were', () => {
  const source = '{ "a" : 1.0, "id": 1234567890123456789 }\r\n\r\n{"email":"a@b.com","id":1234567890123456789,"n":-9007199254740993}\r\n[1, 2]';
  assert.equal(clean(source),
    '{ "a" : 1.0, "id": 1234567890123456789 }\r\n\r\n{"email":"[EMAIL_1]","id":1234567890123456789,"n":-9007199254740993}\r\n[1, 2]');
  assert.equal(cleanText(source).format, 'jsonl');
  assert.equal(cleanText(source).lineCount, 4);
  // Digits inside text and decimals are not whole numbers.
  assert.equal(clean('{"a":"1234567890123456789","b":0.1234567890123456}'), '{\n  "a": "1234567890123456789",\n  "b": 0.1234567890123456\n}');
});

test('cleans one JSON document, also after a byte order mark', () => {
  const result = cleanText('\uFEFF{"password":"hunter2","port":1}');
  assert.equal(result.format, 'json');
  assert.equal(result.text, '{\n  "password": "[SECRET_1]",\n  "port": 1\n}');
  assert.deepEqual(result.hidden[0].lines, [2]);
});

test('cleans plain text logs with JSON lines in between', () => {
  const key = ['-----BEGIN PRIVATE KEY-----', 'abc', 'def', '-----END PRIVATE KEY-----'].join('\n');
  const result = cleanText(`[12:00] start DB_HOST=x\nDB_PASS=two words\n${key}\n{"user":"a@b.com"}\n[12:01] mail a@b.com {"api_key":"k-1"}\n`);
  assert.equal(result.format, 'text');
  assert.equal(result.text,
    '[12:00] start DB_HOST=x\nDB_PASS=[SECRET_1]\n[PRIVATE_KEY_1]\n{"user":"[EMAIL_1]"}\n[12:01] mail [EMAIL_1] {"api_key":"[SECRET_2]"}\n');
  assert.deepEqual(result.hidden.find(({ category }) => category === 'Private key').lines, [3]);
});

test('does not mask a label again, or reuse one that is already in the file', () => {
  const source = lines({ text: 'a@b.com', url: 'https://u:pw@host/?token=abcd', password: 'x', cookie: 'sid=1' })
    + 'DB_PASS=secret one\nCookie: sid=2; a=b\ncurl "https://u:pw@host"\n';
  const once = clean(source);
  assert.equal(clean(once), once);
  assert.equal(clean('seen [EMAIL_1] and a@b.com'), 'seen [EMAIL_1] and [EMAIL_2]');
  assert.equal(cleanText('seen [EMAIL_1]').count, 0);
});

test('hides emails and IDs used as names, and keeps them apart', () => {
  assert.equal(clean(lines({ 'a@b.com': 1, 'c@d.com': 2 }, {})), '{"[EMAIL_1]":1,"[EMAIL_2]":2}\n{}\n');
});

test('can keep personal data, and handles empty input', () => {
  assert.equal(clean('a@b.com password=x1', { includePii: false }), 'a@b.com password=[SECRET_1]');
  assert.deepEqual(cleanText(''), { format: 'text', text: '', lineCount: 0, count: 0, hidden: [] });
  assert.equal(clean('\n\n'), '\n\n');
});

test('labels the same user name alike in every kind of path', () => {
  const once = clean(lines({ cwd: 'C:\\Users\\Maya\\repo', text: 'ls /c/Users/maya/repo' }, { cwd: '/home/sam', escaped: '"C:\\\\Users\\\\maya"' }));
  assert.equal(once, lines({ cwd: 'C:\\Users\\[USER_1]\\repo', text: 'ls /c/Users/[USER_1]/repo' }, { cwd: '/home/[USER_2]', escaped: '"C:\\\\Users\\\\[USER_1]"' }));
  assert.equal(clean(once), once);
});

test('reads UTF-8 and UTF-16 files, and refuses files that are not text', () => {
  const utf16 = (text) => Uint8Array.from([0xff, 0xfe, ...Buffer.from(text, 'utf16le')]);
  assert.equal(decodeText(new TextEncoder().encode('naïve ✓')), 'naïve ✓');
  assert.equal(decodeText(utf16('{"a":"✓"}')), '{"a":"✓"}');
  assert.equal(decodeText(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0])), undefined);
  assert.equal(decodeText(new Uint8Array()), '');
});

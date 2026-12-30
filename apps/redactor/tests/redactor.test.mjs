import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanText } from '../../../packages/core/src/index.ts';
import { SAMPLES } from '../src/samples.ts';
import { cleanedFileName, decodeText, previewOf } from '../src/textFile.ts';

test('reads UTF-8 and UTF-16 files, and refuses files that are not text', () => {
  const utf16 = (text) => Uint8Array.from([0xff, 0xfe, ...Buffer.from(text, 'utf16le')]);
  assert.equal(decodeText(new TextEncoder().encode('naïve ✓')), 'naïve ✓');
  assert.equal(decodeText(utf16('{"a":"✓"}')), '{"a":"✓"}');
  assert.equal(decodeText(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0])), undefined);
  assert.equal(decodeText(new Uint8Array()), '');
});

test('names the cleaned file after the original', () => {
  assert.equal(cleanedFileName('session.jsonl', 'jsonl'), 'session.cleaned.jsonl');
  assert.equal(cleanedFileName('.env', 'text'), '.env.cleaned');
  assert.equal(cleanedFileName(undefined, 'text'), 'cleaned.log');
});

test('cuts a long preview at the end of a line', () => {
  assert.deepEqual(previewOf('ab\ncd', 10), { text: 'ab\ncd', isCut: false });
  assert.deepEqual(previewOf('ab\ncd\nef', 6), { text: 'ab\ncd', isCut: true });
  assert.deepEqual(previewOf('abcdef', 3), { text: 'abc', isCut: true });
});

test('the examples hide every secret and keep what happened', () => {
  const [session, log] = SAMPLES.map(({ text }) => cleanText(text));
  for (const { text } of [session, log]) {
    assert.doesNotMatch(text, /example-pw|maya|sam\.okafor|203\.0\.113|notARealKey/);
  }
  assert.equal(session.format, 'jsonl');
  assert.equal(session.text.match(/\[EMAIL_2\]/g).length, 4);
  assert.match(session.text, /postgres:\/\/support_app:\[SECRET_1\]@db/);
  assert.equal(log.format, 'text');
  assert.equal(log.text.match(/\/home\/\[USER_1\]\/support-bot/g).length, 2);
  assert.match(log.text, /ERROR Payment service refused key \[API_KEY_1\]/);
});

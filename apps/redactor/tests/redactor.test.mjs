import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanText } from '../../../packages/core/src/index.ts';
import { SAMPLES } from '../src/samples.ts';
import { cleanedFileName, previewOf } from '../src/textFile.ts';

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

test('the HAR example hides the login and shows why the call failed', () => {
  const { format, text } = cleanText(SAMPLES[2].text);
  assert.equal(format, 'har');
  assert.doesNotMatch(text, /EXAMPLE-|maya|base64/);
  // The login code in the address, the address parameters and the form.
  assert.equal(text.match(/\[SECRET_1\]/g).length, 3);
  assert.match(text, /the scope tickets:write is missing/);
  assert.equal(cleanedFileName(undefined, format), 'cleaned.har');
});

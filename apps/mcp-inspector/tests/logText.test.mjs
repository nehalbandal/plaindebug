import assert from 'node:assert/strict';
import test from 'node:test';
import { SAMPLES } from '../src/data/samples.ts';
import { isLogText } from '../src/utils/logText.ts';

test('tells a log from one JSON document, also when that document is broken', () => {
  for (const log of [
    '{"a":1}\n{"b":2}', '\uFEFF{"a":1}\r\n{"b":', '{"a":1}\nplain', '[1]\n[2]',
    '[2026-12-30 12:00] started', '[INFO] started', '2026-12-30 started', 'error: no such key\n  at x',
  ]) assert.equal(isLogText(log), true, log);
  for (const json of [
    '', '  ', '{}', '{\n  "a": 1\n}', '[]', '"text"', '12',
    '{\n  "a": 1,\n}', '{"a":1', '[{"a":1},]', '[\n  1,', '["a"', '"tools": []', '}, {"a":1}',
    ...SAMPLES.map((sample) => sample.json),
  ]) assert.equal(isLogText(json), false, json);
});

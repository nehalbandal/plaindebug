import assert from 'node:assert/strict';
import test from 'node:test';
import { checkProviders, redactJson } from '../../../packages/core/src/index.ts';
import { baselineSample, candidateSample } from '../src/samples.ts';

test('built-in candidate sample demonstrates local PII redaction', () => {
  assert.ok(redactJson(candidateSample).count >= 1);
});

test('built-in candidate sample demonstrates one new provider warning', () => {
  const warnings = checkProviders(candidateSample, baselineSample);
  assert.deepEqual(warnings.map(({ rule }) => rule), ['root-union']);
  assert.deepEqual(warnings[0].findings, [{ tool: 'close_issue', detail: 'anyOf', isNew: true }]);
});

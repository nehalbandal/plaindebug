import assert from 'node:assert/strict';
import test from 'node:test';
import { redactJson } from '../../../packages/core/src/index.ts';
import { candidateSample } from '../src/samples.ts';

test('built-in candidate sample demonstrates local PII redaction', () => {
  assert.ok(redactJson(candidateSample).count >= 1);
});

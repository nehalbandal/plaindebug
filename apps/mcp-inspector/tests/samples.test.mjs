import assert from 'node:assert/strict';
import test from 'node:test';
import { redactJson } from '../../../packages/core/src/index.ts';
import { SAMPLES } from '../src/data/samples.ts';
import { validateMcpPayload } from '../src/utils/validateMcpPayload.ts';

// The worker talks to the page through "self", which Node does not have.
let reply;
globalThis.self = { postMessage: (message) => { reply = message; } };
await import('../src/workers/analysis.worker.ts');

function analyze(rawJson) {
  self.onmessage({ data: { id: 1, rawJson, payloadMode: 'auto' } });
  assert.equal(reply.ok, true, reply.error);
  return reply.result;
}

const sample = (label) => SAMPLES.find((entry) => entry.label === label).json;
const rules = (result) => result.lintFindings.map(({ rule, toolName }) => [rule, toolName]);

test('the failed call sample hides every secret and keeps the error', () => {
  const json = sample('Share a failed call');
  const { value, hits } = redactJson(JSON.parse(json));
  assert.deepEqual(Object.fromEntries(hits.map(({ category, count }) => [category, count])), {
    'Bearer token': 1,
    'API key': 1,
    Cookie: 1,
    'URL credential': 1,
    Email: 1,
    'IPv4 address': 1,
    'Phone number': 1,
  });
  const redacted = JSON.stringify(value);
  assert.doesNotMatch(redacted, /notARealKey|example-pw|maya|555 0142|203\.0\.113|support-agent\.token|session-id/);
  assert.match(redacted, /Refund failed for order 48213: Stripe returned 401/);

  const result = analyze(json);
  assert.equal(result.mode, 'runtime');
  assert.deepEqual(rules(result), [
    ['runtime.unpaginated-array', 'structured_content'],
    ['runtime.repeated-keys', 'structured_content'],
  ]);
});

test('the broken JSON sample is valid outside and broken inside', () => {
  const validation = validateMcpPayload(sample('Find broken JSON'));
  assert.equal(validation.outerError, null);
  assert.deepEqual(validation.embeddedWarnings.map(({ path }) => path), ['content[0].text']);
});

test('the tool definitions sample shows each definition rule once', () => {
  const result = analyze(sample('Review tool definitions'));
  assert.equal(result.mode, 'definitions');
  assert.deepEqual(rules(result).sort(), [
    ['schema.deep-nesting', 'create_ticket'],
    ['schema.duplicate-description', 'search_customers'],
    ['tool.oversized-definition', 'create_ticket'],
  ]);
});

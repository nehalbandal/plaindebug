import assert from 'node:assert/strict';
import test from 'node:test';
import { redactPayload } from '../src/utils/redactPayload.ts';

test('redacts credential patterns and common PII locally', () => {
  const input = {
    message: 'Bearer abc.def sk-1234567890abcdef ghp_abcdefghijklmnopqrstuvwxyz123456',
    contact: 'dev@example.com at 192.168.1.4',
    id: '550e8400-e29b-41d4-a716-446655440000',
  };
  const result = redactPayload(input);

  assert.equal(result.value.message, '[REDACTED] [REDACTED] [REDACTED]');
  assert.equal(result.value.contact, '[REDACTED] at [REDACTED]');
  assert.equal(result.value.id, '[REDACTED]');
  assert.equal(result.counts['Bearer token'], 1);
  assert.equal(result.counts['API key'], 2);
  assert.equal(result.counts.Email, 1);
  assert.equal(result.counts['IPv4 address'], 1);
  assert.equal(result.counts.UUID, 1);
  assert.equal(input.message.startsWith('Bearer'), true);
});

test('redacts values under common sensitive field names', () => {
  const result = redactPayload({
    api_key: 'not-a-pattern-shaped-key',
    authorization: 'custom auth value',
    nested: [{ password: 'passphrase' }],
  });

  assert.deepEqual(result.value, {
    api_key: '[REDACTED]',
    authorization: '[REDACTED]',
    nested: [{ password: '[REDACTED]' }],
  });
  assert.equal(result.counts['Sensitive field'], 3);
});

test('reports credential patterns found inside sensitive fields', () => {
  const result = redactPayload({
    authorization: 'Bearer sk-demo-123456',
  });

  assert.deepEqual(result.value, { authorization: '[REDACTED]' });
  assert.equal(result.counts['Bearer token'], 1);
  assert.equal(result.counts['API key'], 1);
  assert.equal(result.counts['Sensitive field'], undefined);
});

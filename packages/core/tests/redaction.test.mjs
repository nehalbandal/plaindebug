import assert from 'node:assert/strict';
import test from 'node:test';
import { redactJson, redactText } from '../src/index.ts';

test('redacts credential patterns and common PII while returning category hits', () => {
  const input = {
    message: 'Bearer abc.def sk-1234567890abcdef ghp_abcdefghijklmnopqrstuvwxyz123456',
    contact: 'dev@example.com at 192.168.1.4',
    id: '550e8400-e29b-41d4-a716-446655440000',
  };
  const original = structuredClone(input);
  const result = redactJson(input);

  assert.equal(result.value.message, '[REDACTED] [REDACTED] [REDACTED]');
  assert.equal(result.value.contact, '[REDACTED] at [REDACTED]');
  assert.equal(result.value.id, '[REDACTED]');
  assert.equal(result.count, 6);
  assert.deepEqual(result.hits, [
    { category: 'Bearer token', count: 1 },
    { category: 'API key', count: 2 },
    { category: 'Email', count: 1 },
    { category: 'IPv4 address', count: 1 },
    { category: 'UUID', count: 1 },
  ]);
  assert.deepEqual(input, original);
});

test('redacts sensitive field values and detects patterns inside them', () => {
  const result = redactJson({
    api_key: 'sk-1234567890abcdef',
    authorization: 'Bearer sk-demo-123456',
    password: 'passphrase',
  });

  assert.deepEqual(result.value, {
    api_key: '[REDACTED]',
    authorization: '[REDACTED]',
    password: '[REDACTED]',
  });
  assert.deepEqual(result.hits, [
    { category: 'Sensitive field', count: 1 },
    { category: 'Bearer token', count: 1 },
    { category: 'API key', count: 2 },
  ]);
});

test('supports opting out of PII patterns and redacting plain text', () => {
  const result = redactText('dev@example.com Bearer abc.def', { includePii: false });

  assert.equal(result.value, 'dev@example.com [REDACTED]');
  assert.deepEqual(result.hits, [{ category: 'Bearer token', count: 1 }]);
});

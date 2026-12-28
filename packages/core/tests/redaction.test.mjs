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

test('keeps token counts and tokenizer names but still masks token credentials', () => {
  const usage = {
    max_tokens: 1024,
    maxOutputTokens: null,
    token_count: 12,
    tokenizer: 'cl100k_base',
    completion_tokens_details: { reasoning_tokens: 3 },
    inputSchema: { properties: { max_tokens: { type: 'integer', minimum: 1 } } },
  };
  assert.deepEqual(redactJson(usage).value, usage);
  assert.equal(redactJson(usage).count, 0);

  const secrets = {
    token: 123456,
    access_token: 'abc',
    refresh_tokens: ['abc'],
    session_tokens: { alice: 'abc' },
    tokenizer_api_token: 'abc',
    client_secret: 42,
    password: { type: 'integer' },
  };
  const result = redactJson(secrets);
  assert.deepEqual(Object.values(result.value), Array(7).fill('[REDACTED]'));
  assert.equal(result.count, 7);
});

test('redacts formatted phone numbers and US social security numbers', () => {
  for (const phone of ['(415) 555-0132', '415-555-0132', '415.555.0132', '415 555-0132', '(415) 555 0132', '1-415-555-0132', '+1 415 555 0132', '+91 98765 43210', '+442079460958']) {
    const result = redactText(`call ${phone}.`);
    assert.equal(result.value, 'call [REDACTED].', phone);
    assert.deepEqual(result.hits, [{ category: 'Phone number', count: 1 }], phone);
  }
  assert.deepEqual(redactText('ssn 123-45-6789').hits, [{ category: 'US SSN', count: 1 }]);
  assert.equal(redactText('415-555-0132 123-45-6789', { includePii: false }).count, 0);
});

test('leaves numbers that are not phone numbers or social security numbers', () => {
  const text = '2026-12-28T10:13:57.0660879Z 1735380837 4155550132 000-12-3456 900-12-3456 v1.2.3 +05:30 +1500 100 200 3000-4000';
  assert.equal(redactText(text).value, text);
});

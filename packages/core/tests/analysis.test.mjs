import assert from 'node:assert/strict';
import test from 'node:test';
import { diffJson, formatMarkdownSummary, redactJson } from '../src/index.ts';

test('classifies required fields, removed properties, type narrowing and enum changes', () => {
  const before = {
    type: 'object',
    properties: {
      query: { type: ['string', 'number'] },
      state: { type: 'string', enum: ['open', 'closed'] },
      legacy: { type: 'boolean' },
      fresh: { type: 'boolean' },
    },
    required: ['query'],
  };
  const after = {
    type: 'object',
    properties: {
      query: { type: 'string' },
      state: { type: 'string', enum: ['open', 'all'] },
      fresh: { type: 'boolean' },
      optional: { type: 'string' },
    },
    required: ['query', 'fresh'],
  };
  const changes = diffJson(before, after);

  assert.ok(changes.some((change) => change.category === 'breaking' && change.title === 'Newly required: fresh'));
  assert.ok(changes.some((change) => change.category === 'breaking' && change.title === 'Property removed: legacy'));
  assert.ok(changes.some((change) => change.category === 'breaking' && change.title === 'Accepted type narrowed'));
  assert.ok(changes.some((change) => change.category === 'breaking' && change.title === 'Enum value removed: closed'));
  assert.ok(changes.some((change) => change.category === 'additive' && change.title === 'Enum value added: all'));
  assert.ok(changes.some((change) => change.category === 'additive' && change.title === 'Optional property added: optional'));
  assert.ok(!changes.some((change) => change.title === 'Required property added: fresh'));
});

test('distinguishes new optional and required properties without duplicate required changes', () => {
  const before = {
    type: 'object',
    properties: {
      existing: { type: 'string' },
    },
    required: [],
  };
  const after = {
    type: 'object',
    properties: {
      existing: { type: 'string' },
      optional: { type: 'string' },
      required: { type: 'string' },
    },
    required: ['required', 'existing'],
  };
  const changes = diffJson(before, after);

  assert.ok(changes.some((change) => change.category === 'additive' && change.title === 'Optional property added: optional'));
  assert.ok(changes.some((change) => change.category === 'breaking' && change.title === 'Required property added: required'));
  assert.ok(!changes.some((change) => change.title === 'Optional property added: required'));
  assert.ok(!changes.some((change) => change.title === 'Newly required: required'));
  assert.ok(changes.some((change) => change.category === 'breaking' && change.title === 'Newly required: existing'));
});

test('matches MCP tools by name and classifies removed tools as breaking', () => {
  const changes = diffJson(
    { tools: [{ name: 'old_tool', description: 'Old' }, { name: 'keep', description: 'Before' }] },
    { tools: [{ name: 'keep', description: 'After' }, { name: 'new_tool' }] },
  );
  assert.ok(changes.some((change) => change.category === 'breaking' && change.title === 'Tool removed: old_tool'));
  assert.ok(changes.some((change) => change.category === 'additive' && change.title === 'Tool added: new_tool'));
  assert.ok(changes.some((change) => change.category === 'metadata' && change.title === 'Description changed'));
});

test('redacts credentials, custom sensitive keys, and optional PII without mutating input', () => {
  const input = {
    authorization: 'Bearer abc.def',
    api_key: 'sk-1234567890abcdef',
    owner: 'person@example.com from 192.168.1.4',
    note: 'ghp_abcdefghijklmnopqrstuvwxyz123456',
  };
  const original = structuredClone(input);

  const redacted = redactJson(input, { includePii: true });
  assert.equal(redacted.count, 5);
  assert.equal(redacted.value.authorization, '[REDACTED]');
  assert.equal(redacted.value.api_key, '[REDACTED]');
  assert.match(String(redacted.value.owner), /\[REDACTED\].*\[REDACTED\]/);
  assert.equal(redacted.value.note, '[REDACTED]');
  assert.deepEqual(input, original);

  const noPii = redactJson({ email: 'person@example.com', key: 'Bearer abc.def' }, { includePii: false });
  assert.equal(noPii.count, 1);
  assert.equal(noPii.value.email, 'person@example.com');
});

test('redacts credential and PII patterns from Markdown report text', () => {
  const markdown = 'Tool added: sk-1234567890abcdef; owner dev@example.com';
  const result = redactJson(markdown, { includePii: true });

  assert.equal(result.value, 'Tool added: [REDACTED]; owner [REDACTED]');
  assert.equal(result.count, 2);
});

test('formats and redacts Markdown summaries before returning them', () => {
  const markdown = formatMarkdownSummary(
    [
      {
        id: 'metadata-change',
        category: 'metadata',
        path: 'tools.description',
        title: 'Description changed',
      },
      {
        id: 'tool-added',
        category: 'additive',
        path: 'tools.sk-1234567890abcdef',
        title: 'Tool added: dev@example.com',
      },
      {
        id: 'tool-removed',
        category: 'breaking',
        path: 'tools.old',
        title: 'Tool removed: old',
      },
    ],
    {
      redactionCount: 1,
    },
  );

  assert.match(markdown, /\[REDACTED\]/);
  assert.doesNotMatch(markdown, /sk-1234567890abcdef|dev@example\.com/);
  assert.doesNotMatch(markdown, /Approx\. token delta/);
  assert.ok(markdown.indexOf('| Breaking |') < markdown.indexOf('| Additive |'));
  assert.ok(markdown.indexOf('| Additive |') < markdown.indexOf('| Metadata |'));
  assert.match(markdown, /Generated locally/);
});

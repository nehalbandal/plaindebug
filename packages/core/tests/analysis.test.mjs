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

const found = (before, after) => diffJson(before, after).map(({ category, title }) => `${category}: ${title}`);
const id = { id: { type: 'string' } };

test('treats a first required list as newly required fields', () => {
  const open = { type: 'object', properties: id };
  const strict = { ...open, required: ['id'] };

  assert.deepEqual(found(open, strict), ['breaking: Newly required: id']);
  assert.deepEqual(found(strict, open), ['additive: No longer required: id']);
  assert.deepEqual(found({ type: 'object' }, strict), ['breaking: Required property added: id']);
  assert.deepEqual(found({ type: 'object' }, { type: 'object', required: ['id'] }), ['breaking: Newly required: id']);
});

test('treats a newly added enum as a restriction and its removal as loosening', () => {
  const open = { properties: id };
  const limited = { properties: { id: { type: 'string', enum: ['a'] } } };

  assert.deepEqual(found(open, limited), ['breaking: Allowed values restricted']);
  assert.deepEqual(found(limited, open), ['additive: Allowed values no longer restricted']);
});

test('treats closing a schema to extra properties as breaking', () => {
  const open = { type: 'object', properties: id };
  const closed = { ...open, additionalProperties: false };

  for (const before of [open, { ...open, additionalProperties: true }]) {
    assert.deepEqual(found(before, closed), ['breaking: Extra properties no longer allowed']);
  }
  assert.ok(!found(closed, open).some((change) => change.startsWith('breaking')));
});

test('does not read properties named like keywords as constraints', () => {
  const schema = (names) => ({ properties: Object.fromEntries(names.map((name) => [name, { type: 'string' }])) });
  const names = ['required', 'enum', 'additionalProperties', 'outputSchema'];

  assert.deepEqual(found(schema(names), schema(names)), []);
  assert.deepEqual(found(schema([]), schema(names)), names.map((name) => `additive: Optional property added: ${name}`));
});

const tool = (extra) => ({ tools: [{ name: 't', ...extra }] });
const output = (before, after) => found(tool({ outputSchema: before }), tool({ outputSchema: after }));

test('judges outputSchema by what readers can rely on', () => {
  const guaranteed = { type: 'object', properties: id, required: ['id'] };
  const optional = { type: 'object', properties: id };
  assert.deepEqual(output(guaranteed, optional), ['breaking: No longer guaranteed: id']);
  assert.deepEqual(output(guaranteed, { ...guaranteed, required: [] }), ['breaking: No longer guaranteed: id']);
  assert.deepEqual(output(optional, guaranteed), ['additive: Now guaranteed: id']);
  assert.deepEqual(output(guaranteed, guaranteed), []);

  assert.deepEqual(output({ type: 'string' }, { type: ['string', 'null'] }), ['breaking: Output type expanded']);
  assert.deepEqual(output({ type: ['string', 'null'] }, { type: 'string' }), ['additive: Output type narrowed']);

  assert.deepEqual(output({ enum: ['a'] }, { enum: ['a', 'b'] }), ['additive: Enum value added: b']);
  assert.deepEqual(output({ enum: ['a', 'b'] }, { enum: ['a'] }), ['additive: Enum value removed: b']);
  assert.deepEqual(output({}, { enum: ['a'] }), ['additive: Allowed values restricted']);
  assert.deepEqual(output({ enum: ['a'] }, {}), ['additive: Allowed values no longer restricted']);
  assert.ok(!output({}, { additionalProperties: false }).some((change) => change.startsWith('breaking')));
});

test('does not block a new guaranteed output field, but blocks removing the output schema', () => {
  const before = { type: 'object', properties: {}, required: [] };
  const after = { type: 'object', properties: id, required: ['id'] };
  assert.deepEqual(output(before, after), ['additive: Output property added: id']);

  assert.deepEqual(found(tool({ outputSchema: after }), tool({})), ['breaking: Output schema removed']);
});

test('keeps input rules for an input property named outputSchema', () => {
  const input = (required) => tool({ inputSchema: { properties: { outputSchema: { properties: id, required } } } });
  assert.deepEqual(found(input([]), input(['id'])), ['breaking: Newly required: id']);
});

test('treats integer as a subset of number', () => {
  const input = (before, after) => found({ type: before }, { type: after });
  assert.deepEqual(input('integer', 'number'), ['additive: Accepted type expanded']);
  assert.deepEqual(input('number', 'integer'), ['breaking: Accepted type narrowed']);
  assert.deepEqual(input(['integer', 'null'], ['number', 'null']), ['additive: Accepted type expanded']);
  assert.deepEqual(input(['integer', 'number'], 'number'), ['metadata: Value changed']);

  assert.deepEqual(output({ type: 'integer' }, { type: 'number' }), ['breaking: Output type expanded']);
  assert.deepEqual(output({ type: 'number' }, { type: 'integer' }), ['additive: Output type narrowed']);
});

test('reports reopening a schema to extra properties as additive', () => {
  const closed = { type: 'object', properties: id, additionalProperties: false };
  const { additionalProperties, ...open } = closed;

  for (const after of [open, { ...open, additionalProperties: true }]) {
    assert.deepEqual(found(closed, after), ['additive: Extra properties now allowed']);
  }
});

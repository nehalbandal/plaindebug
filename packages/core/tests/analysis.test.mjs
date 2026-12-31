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

test('reports a removed required field once', () => {
  const before = { type: 'object', properties: id, required: ['id'] };
  for (const after of [{ type: 'object', properties: {}, required: [] }, { type: 'object' }]) {
    assert.deepEqual(input(before, after), ['breaking: Property removed: id']);
    assert.deepEqual(output(before, after), ['breaking: Property removed: id']);
  }
  // A name that was never described has no other entry.
  assert.deepEqual(input({ type: 'object', required: ['id'] }, { type: 'object' }), ['additive: No longer required: id']);
});

test('does not block a new guaranteed output field, but blocks removing the output schema', () => {
  const before = { type: 'object', properties: {}, required: [] };
  const after = { type: 'object', properties: id, required: ['id'] };
  assert.deepEqual(output(before, after), ['additive: Output property added: id']);

  assert.deepEqual(found(tool({ outputSchema: after }), tool({})), ['breaking: Output schema removed']);
});

test('blocks a new output field when the old schema allowed no extras', () => {
  const schema = (properties, extra) => ({ type: 'object', properties, ...extra });
  const closed = { additionalProperties: false };
  const more = { ...id, name: { type: 'string' } };
  const title = 'Output property added where extras were not allowed: name';

  // Clients check results against the copy they already hold, so only the old schema matters.
  assert.deepEqual(output(schema(id, closed), schema(more, closed)), [`breaking: ${title}`]);
  assert.ok(output(schema(id, closed), schema(more)).includes(`breaking: ${title}`));
  assert.ok(output(closed, schema(more, closed)).includes(`breaking: ${title}`));

  // Nested objects and list items follow the same rule.
  const nested = (properties) => schema({ rows: { type: 'array', items: schema(properties, closed) } });
  assert.deepEqual(output(nested(id), nested(more)), [`breaking: ${title}`]);

  assert.deepEqual(output(schema(id), schema(more)), ['additive: Output property added: name']);
  // The new name may already have been allowed by a pattern.
  const patterned = { ...closed, patternProperties: { '^n': {} } };
  assert.deepEqual(output(schema(id, patterned), schema(more, patterned)), ['additive: Output property added: name']);
  // An input that starts accepting one more optional field breaks nobody.
  assert.deepEqual(
    found(tool({ inputSchema: schema(id, closed) }), tool({ inputSchema: schema(more, closed) })),
    ['additive: Optional property added: name'],
  );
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
  const { additionalProperties: _removed, ...open } = closed;

  for (const after of [open, { ...open, additionalProperties: true }]) {
    assert.deepEqual(found(closed, after), ['additive: Extra properties now allowed']);
  }
});

const input = (before, after) => found(tool({ inputSchema: before }), tool({ inputSchema: after }));
const field = (schema, required = []) => ({ type: 'object', properties: { a: schema }, required });
const blocks = (changes) => changes.filter((change) => change.startsWith('breaking'));

test('does not block a required input that has a default', () => {
  const plain = { type: 'string' };
  const defaulted = { type: 'string', default: 'x' };
  const none = { type: 'object', properties: {} };

  assert.deepEqual(input(none, field(defaulted, ['a'])), ['additive: Required property added with default: a']);
  assert.deepEqual(input(field(defaulted), field(defaulted, ['a'])), ['additive: Newly required with default: a']);
  assert.deepEqual(blocks(input(field(plain), field(plain, ['a']))), ['breaking: Newly required: a']);
  assert.deepEqual(blocks(input(field(defaulted, ['a']), field(plain, ['a']))), ['breaking: Default removed from required input: a']);
});

test('judges added and tightened limits', () => {
  const string = (extra) => field({ type: 'string', ...extra });
  assert.deepEqual(input(string({}), string({ maxLength: 5 })), ['breaking: Limit added: maxLength']);
  assert.deepEqual(input(string({}), string({ pattern: '^a' })), ['breaking: Limit added: pattern']);
  assert.deepEqual(input(string({ minimum: 1 }), string({ minimum: 2 })), ['breaking: Limit tightened: minimum']);
  assert.deepEqual(input(string({ maxItems: 9 }), string({ maxItems: 2 })), ['breaking: Limit tightened: maxItems']);
  assert.deepEqual(input(string({ minimum: 2 }), string({ minimum: 1 })), ['additive: Limit loosened: minimum']);
  assert.deepEqual(input(string({ maxLength: 5 }), string({})), ['additive: Limit removed: maxLength']);
  assert.deepEqual(input(string({ pattern: '^a' }), string({ pattern: '^b' })), ['metadata: Value changed']);
  assert.deepEqual(blocks(output(string({}), string({ maxLength: 5 }))), []);
  assert.deepEqual(blocks(output(string({ maxLength: 5 }), string({}))), []);
});

test('judges a type being added or removed', () => {
  assert.deepEqual(input(field({}), field({ type: 'string' })), ['breaking: Accepted type restricted']);
  assert.deepEqual(input(field({ type: 'string' }), field({})), ['additive: Accepted type no longer restricted']);
  assert.deepEqual(blocks(output(field({}), field({ type: 'string' }))), []);
  assert.deepEqual(blocks(output(field({ type: 'string' }), field({}))), ['breaking: Output type no longer guaranteed']);
  assert.deepEqual(blocks(input({ properties: {} }, { type: 'object', properties: {} })), []);
  assert.deepEqual(blocks(input(field({ default: {} }), field({ default: { type: 'x', maximum: 1 } }))), []);
});

test('matches anyOf options by content rather than position', () => {
  const union = (...anyOf) => field({ anyOf });
  const text = { type: 'string' };
  const number = { type: 'number' };
  const nothing = { type: 'null' };

  assert.deepEqual(input(union(text, number), union(number, text)), []);
  assert.deepEqual(input(union(text, number, nothing), union(number, nothing)), ['breaking: Accepted option removed']);
  assert.deepEqual(input(union(text), union(nothing, text)), ['additive: Accepted option added']);
  assert.deepEqual(input(union({ type: 'integer' }), union(number)), ['additive: Accepted type expanded']);
  assert.deepEqual(input(union(text, { ...number, maximum: 9 }), union({ ...number, maximum: 5 }, text)), ['breaking: Limit tightened: maximum']);
  assert.deepEqual(blocks(output(union(text), union(text, nothing))), ['breaking: Output option added']);
  assert.deepEqual(blocks(output(union(text, nothing), union(text))), []);
});

test('judges additionalProperties changing to or from a schema', () => {
  const open = { type: 'object', properties: {} };
  const typed = { ...open, additionalProperties: { type: 'string' } };

  assert.deepEqual(input(open, typed), ['breaking: Extra properties now restricted']);
  assert.deepEqual(input(typed, open), ['additive: Extra properties no longer restricted']);
  assert.deepEqual(input({ ...open, additionalProperties: false }, typed), ['additive: Extra properties now allowed']);
});

test('blocks removing an input schema', () => {
  for (const key of ['inputSchema', 'input_schema', 'parameters']) {
    assert.deepEqual(found(tool({ [key]: { type: 'object' } }), tool({})), ['breaking: Input schema removed']);
  }
});

test('matches OpenAI-style tools and bare tool arrays by name', () => {
  const openai = (name, properties = {}) => ({ type: 'function', function: { name, parameters: { type: 'object', properties } } });
  const mcp = (name) => ({ name, inputSchema: { type: 'object' } });

  for (const wrap of [(tools) => ({ tools }), (tools) => tools]) {
    assert.deepEqual(found(wrap([openai('a'), openai('b')]), wrap([openai('b'), openai('a')])), []);
    assert.deepEqual(found(wrap([mcp('a'), mcp('b')]), wrap([mcp('b'), mcp('a')])), []);
    assert.deepEqual(found(wrap([openai('a'), openai('b')]), wrap([openai('b')])), ['breaking: Tool removed: a']);
    assert.deepEqual(
      found(wrap([openai('a', { q: { type: 'string' } }), { type: 'web_search' }]), wrap([{ type: 'web_search' }, openai('a')])),
      ['breaking: Property removed: q'],
    );
  }
});

const user = { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] };
const withUser = (schema, $defs) => ({ type: 'object', properties: { user: schema }, ...($defs ? { $defs } : {}) });
const ref = { $ref: '#/$defs/User' };

test('follows local $ref, so moving a schema into $defs is not a change', () => {
  assert.deepEqual(input(withUser(user), withUser(ref, { User: user })), []);
  assert.deepEqual(input(withUser(ref, { User: user }), withUser(user)), []);
  assert.deepEqual(found(withUser(user), { ...withUser({ $ref: '#/definitions/User' }), definitions: { User: user } }), []);
  assert.deepEqual(input(withUser(user), withUser(ref, { User: user, Unused: { type: 'string' } })), ['metadata: Key added: $defs']);
});

test('judges changes made behind a $ref in the direction of its schema', () => {
  const limited = { type: 'object', properties: { id: { type: 'string', maxLength: 1 } }, required: ['id'] };
  assert.deepEqual(input(withUser(user), withUser(ref, { User: limited })), ['breaking: Limit added: maxLength']);
  assert.deepEqual(input(withUser(ref, { User: user }), withUser(ref, { User: limited })), ['breaking: Limit added: maxLength']);
  assert.deepEqual(blocks(output(withUser(ref, { User: user }), withUser(ref, { User: limited }))), []);
});

test('keeps keys written next to a $ref', () => {
  const extended = { ...ref, properties: { age: { type: 'number' } }, required: ['age'] };
  const inline = { type: 'object', properties: { ...user.properties, age: { type: 'number' } }, required: ['id', 'age'] };
  assert.deepEqual(input(withUser(inline), withUser(extended, { User: user })), []);
});

test('copes with recursive, missing and repeatedly nested references', () => {
  const node = (extra) => ({ type: 'object', properties: { next: { $ref: '#/$defs/Node' }, ...extra } });
  const tree = (extra) => ({ $ref: '#/$defs/Node', $defs: { Node: node(extra) } });
  assert.deepEqual(input(tree(), tree()), []);
  assert.ok(input(tree({ v: { type: 'string' } }), tree()).includes('breaking: Property removed: v'));
  assert.deepEqual(input({ $ref: '#/$defs/Gone' }, { $ref: 'https://example.com/s.json' }), ['metadata: Value changed']);

  // Each level refers to the next twice, which would double in size 40 times.
  const nested = (leaf) => ({
    $ref: '#/$defs/d0',
    $defs: Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`d${i}`, i === 40 ? leaf : {
      properties: { a: { $ref: `#/$defs/d${i + 1}` }, b: { $ref: `#/$defs/d${i + 1}` } },
    }])),
  });
  assert.deepEqual(input(nested({ type: 'string' }), nested({ type: 'number' })), ['breaking: Accepted type narrowed']);
});

test('judges multipleOf, uniqueItems and format', () => {
  const number = (extra) => field({ type: 'number', ...extra });
  assert.deepEqual(input(number({}), number({ multipleOf: 5 })), ['breaking: Limit added: multipleOf']);
  assert.deepEqual(input(number({ multipleOf: 2 }), number({ multipleOf: 4 })), ['breaking: Limit tightened: multipleOf']);
  assert.deepEqual(input(number({ multipleOf: 2 }), number({ multipleOf: 3 })), ['breaking: Limit tightened: multipleOf']);
  assert.deepEqual(input(number({ multipleOf: 0.3 }), number({ multipleOf: 0.1 })), ['additive: Limit loosened: multipleOf']);
  assert.deepEqual(input(number({}), number({ uniqueItems: true })), ['breaking: Limit added: uniqueItems']);
  assert.deepEqual(input(number({ uniqueItems: true }), number({ uniqueItems: false })), ['additive: Limit removed: uniqueItems']);
  assert.deepEqual(blocks(input(number({}), number({ uniqueItems: false }))), []);
  assert.deepEqual(input(number({}), number({ format: 'email' })), ['breaking: Limit added: format']);
  assert.deepEqual(input(number({ format: 'email' }), number({})), ['additive: Limit removed: format']);
});

test('judges anyOf and oneOf appearing or disappearing', () => {
  const text = { type: 'string', description: 'd' };
  const nullable = { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'd' };

  assert.deepEqual(input(field(text), field(nullable)), ['additive: Accepted option added']);
  assert.deepEqual(input(field(nullable), field(text)), ['breaking: Accepted option removed']);
  assert.deepEqual(blocks(output(field(text), field(nullable))), ['breaking: Output option added']);
  assert.deepEqual(input(field(text), field({ anyOf: [{ type: 'number' }], description: 'd' })), ['breaking: Accepted type narrowed']);

  assert.deepEqual(input(field({}), field({ anyOf: [{ type: 'string' }] })), ['breaking: Accepted options restricted']);
  assert.deepEqual(input(field({ type: 'string' }), field({ type: 'string', oneOf: [{ maxLength: 1 }] })), ['breaking: Accepted options restricted']);
  assert.deepEqual(input(field({ oneOf: [{ type: 'string' }] }), field({})), ['additive: Accepted options no longer restricted']);
  assert.deepEqual(input(field({ anyOf: [text] }), field({ oneOf: [text] })), []);
});

test('still compares definitions that could not be written out in place', () => {
  const defs = (type, extra = {}) => ({ ...extra, $defs: { User: { properties: { id: { type } } } } });
  // A file of definitions only, and a reference by anchor, which is not followed.
  for (const extra of [{}, { $ref: '#User' }]) {
    assert.deepEqual(input(defs('string', extra), defs('number', extra)), ['breaking: Accepted type narrowed']);
  }
});

test('judges a swapped format by whether the old values still fit', () => {
  const format = (name) => field({ type: 'string', format: name });
  assert.deepEqual(input(format('email'), format('date')), ['breaking: Limit tightened: format']);
  assert.deepEqual(input(format('uri-reference'), format('uri')), ['breaking: Limit tightened: format']);
  assert.deepEqual(input(format('uri'), format('uri-reference')), ['additive: Limit loosened: format']);
  assert.deepEqual(input(format('int32'), format('int64')), ['additive: Limit loosened: format']);
  assert.deepEqual(blocks(output(format('email'), format('date'))), []);
});

test('follows a $ref to a named anchor', () => {
  for (const anchor of [{ $anchor: 'User' }, { $id: '#User' }]) {
    const anchored = (schema) => withUser({ $ref: '#User' }, { Person: { ...schema, ...anchor } });
    assert.deepEqual(input(withUser(user), anchored(user)), []);
    assert.deepEqual(input(anchored(user), anchored({ ...user, properties: {}, required: [] })), [
      'breaking: Property removed: id',
    ]);
  }
});

test('reads the parts of allOf as one schema', () => {
  const described = { allOf: [ref], description: 'd' };
  assert.deepEqual(input(withUser({ ...user, description: 'd' }), withUser(described, { User: user })), []);

  const age = { properties: { age: { type: 'number' } }, required: ['age'] };
  const joined = { type: 'object', properties: { ...user.properties, ...age.properties }, required: ['id', 'age'] };
  assert.deepEqual(input(withUser(joined), withUser({ allOf: [user, age] })), []);
  assert.deepEqual(input(withUser(user), withUser({ allOf: [user, age] })), ['breaking: Required property added: age']);

  const text = (...allOf) => field({ allOf });
  assert.deepEqual(input(text({ type: 'string' }), text({ type: 'string' }, { maxLength: 1 })), ['breaking: Limit added: maxLength']);
  assert.deepEqual(input(field({ type: 'number', maximum: 5 }), text({ type: 'integer', maximum: 9 }, { type: 'number', maximum: 5 })), [
    'breaking: Accepted type narrowed',
  ]);
});

test('leaves allOf as written when its parts cannot be joined', () => {
  const conflicts = [
    [{ pattern: 'a' }, { pattern: 'b' }],
    [{ type: 'string' }, { type: 'number' }],
    // additionalProperties only sees the properties written beside it.
    [{ properties: { a: {} }, additionalProperties: false }, { properties: { b: {} } }],
  ];
  for (const allOf of conflicts) {
    assert.deepEqual(input(field({ allOf }), field({ allOf })), []);
    assert.ok(input(field({}), field({ allOf })).includes('metadata: Key added: allOf'));
  }
});

const annotated = (annotations) => ({
  tools: [{ name: 'files', inputSchema: { type: 'object' }, ...(annotations ? { annotations } : {}) }],
});
const hints = (before, after) => diffJson(annotated(before), annotated(after))
  .filter((change) => change.title.startsWith('Tool '))
  .map((change) => `${change.category}: ${change.title}`);

test('blocks a tool that stops being read-only, even when the hint is only removed', () => {
  const expected = ['breaking: Tool no longer read-only'];
  assert.deepEqual(hints({ readOnlyHint: true }, { readOnlyHint: false }), expected);
  assert.deepEqual(hints({ readOnlyHint: true }, {}), expected);
  assert.deepEqual(hints({ readOnlyHint: true }, undefined), expected);
  // The other hints only matter for a tool that was already able to write.
  assert.deepEqual(hints({ readOnlyHint: true, idempotentHint: true }, { destructiveHint: true }), expected);
});

test('blocks a writing tool that becomes destructive or stops being idempotent', () => {
  const destructive = ['breaking: Tool may now be destructive'];
  assert.deepEqual(hints({ destructiveHint: false }, { destructiveHint: true }), destructive);
  assert.deepEqual(hints({ destructiveHint: false }, undefined), destructive);
  const repeat = ['breaking: Tool no longer idempotent'];
  assert.deepEqual(hints({ idempotentHint: true }, { idempotentHint: false }), repeat);
  assert.deepEqual(hints({ idempotentHint: true }, undefined), repeat);
});

test('shows safer claims without blocking', () => {
  assert.deepEqual(hints(undefined, { readOnlyHint: true }), ['additive: Tool now claims to be read-only']);
  assert.deepEqual(hints(undefined, { destructiveHint: false }), ['additive: Tool now claims to be non-destructive']);
  assert.deepEqual(hints({}, { idempotentHint: true }), ['additive: Tool now claims to be idempotent']);
});

test('ignores hints whose effective value is unchanged', () => {
  const defaults = { readOnlyHint: false, destructiveHint: true, idempotentHint: false };
  assert.deepEqual(hints(undefined, defaults), []);
  assert.deepEqual(hints(defaults, undefined), []);
  // Destructive and idempotent mean nothing on a read-only tool.
  assert.deepEqual(hints({ readOnlyHint: true, destructiveHint: false }, { readOnlyHint: true }), []);
});

test('reports a hint once and leaves other annotations as metadata', () => {
  const flipped = diffJson(annotated({ readOnlyHint: true }), annotated({ readOnlyHint: false }));
  assert.deepEqual(flipped.map((change) => change.path), ['tools.files.annotations.readOnlyHint']);
  const other = diffJson(annotated({ title: 'a', openWorldHint: false }), annotated({ title: 'b', openWorldHint: true }));
  assert.deepEqual(other.map((change) => change.category), ['metadata', 'metadata']);
  // A property that happens to be called annotations is an ordinary property.
  const property = (type) => ({ name: 'x', inputSchema: { properties: { annotations: { type } } } });
  assert.ok(diffJson(property('number'), property('string')).some((change) => change.category === 'breaking'));
});

const reportRows = (path, title) => formatMarkdownSummary(
  [{ id: 'x', category: 'breaking', path, title }],
  { redactionCount: 0 },
).split('\n').filter((line) => line.startsWith('| Breaking |'));

test('keeps a report row intact when names or values contain Markdown', () => {
  assert.deepEqual(reportRows('tools.a|b\nc', 'Enum value removed: x|y\r\nz'), [
    '| Breaking | `tools.a\\|b c` | Enum value removed: x\\|y z | Calls that use this value can now be rejected. |',
  ]);
  assert.deepEqual(reportRows('tools.a`b', 'Tool removed: [docs](http://x) <img> **b** `c` _d_'), [
    '| Breaking | `` tools.a`b `` | Tool removed: [docs\\](http://x) \\<img> \\*\\*b\\*\\* \\`c\\` \\_d\\_ | Calls to this tool will fail. |',
  ]);
});

test('leaves ordinary names readable and redacts before escaping', () => {
  assert.deepEqual(reportRows('tools.delete_file', 'Tool removed: delete_file'), [
    '| Breaking | `tools.delete_file` | Tool removed: delete_file | Calls to this tool will fail. |',
  ]);
  const [row] = reportRows('tools.x', 'Enum value removed: password=ab*cd|ef');
  assert.equal(row, '| Breaking | `tools.x` | Enum value removed: password=[REDACTED] | Calls that use this value can now be rejected. |');
});

test('marks changes whose key says the value is secret, and only those', () => {
  const marked = (before, after) => diffJson(before, after).map(({ path, sensitive }) => [path, sensitive]);
  assert.deepEqual(marked({ a: { password: 'x' }, b: 1 }, { a: { password: 'y' }, b: 2 }), [
    ['a.password', true], ['b', undefined],
  ]);
  assert.deepEqual(marked({ auth: { token: { id: 'x' } } }, { auth: { token: { id: 'y' } } }), [['auth.token.id', true]]);
  assert.deepEqual(marked({}, { api_key: 'x' }), [['api_key', true]]);
  // The key can change together with the value.
  assert.deepEqual(marked([{ name: 'API_KEY', value: 'x' }], [{ name: 'REGION', value: 'y' }]), [
    ['[0].name', undefined], ['[0].value', true],
  ]);
  assert.deepEqual(marked({ max_tokens: 1 }, { max_tokens: 2 }), [['max_tokens', undefined]]);
});

test('an input named "description" or "type" is compared like any other', () => {
  const issue = (name, schema) => ({
    tools: [{ name: 'create_issue', inputSchema: { type: 'object', properties: { [name]: schema } } }],
  });
  const text = { type: 'string', description: 'Before' };
  for (const name of ['description', 'type', 'body']) {
    const titles = (after) => diffJson(issue(name, text), issue(name, after)).map(({ category, title }) => `${category}: ${title}`);
    assert.deepEqual(titles({ ...text, type: 'integer' }), ['breaking: Accepted type narrowed'], name);
    assert.deepEqual(titles({ ...text, maxLength: 5 }), ['breaking: Limit added: maxLength'], name);
    assert.deepEqual(titles({ ...text, description: 'After' }), ['metadata: Description changed'], name);
  }
});

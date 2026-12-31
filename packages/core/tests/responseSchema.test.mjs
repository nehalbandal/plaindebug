import assert from 'node:assert/strict';
import test from 'node:test';
import { diffJson, explainChange, findSchemaRole, formatMarkdownSummary } from '../src/index.ts';

const schema = (properties, extra = {}) =>
  ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false, ...extra });
const text = { type: 'string' };
const chat = (value, extra = {}) => ({ type: 'json_schema', json_schema: { name: 'ticket', strict: true, schema: value, ...extra } });
const list = (changes) => changes.map(({ category, title }) => `${category}: ${title}`).sort();

const before = schema({ status: { type: 'string', enum: ['open'] }, note: text });
const after = schema({ status: { type: 'string', enum: ['open', 'closed'] }, note: { type: ['string', 'null'] }, extra: text });
const expected = ['additive: Enum value added: closed', 'additive: Output property added: extra', 'breaking: Output type expanded'];

test('recognises a response schema in every provider format', () => {
  const formats = {
    'OpenAI Chat Completions': (value) => ({ model: 'm', response_format: chat(value) }),
    'OpenAI Chat Completions, format only': (value) => chat(value),
    'OpenAI Responses': (value) => ({ model: 'm', text: { verbosity: 'low', format: { type: 'json_schema', name: 'ticket', strict: true, schema: value } } }),
    Anthropic: (value) => ({ model: 'm', output_config: { format: { type: 'json_schema', schema: value } } }),
    'Anthropic, older name': (value) => ({ model: 'm', output_format: { type: 'json_schema', schema: value } }),
  };
  for (const [name, wrap] of Object.entries(formats)) {
    assert.equal(findSchemaRole(wrap(before), wrap(after)), 'response', name);
    assert.deepEqual(list(diffJson(wrap(before), wrap(after))), expected, name);
    // A file may hold the plain schema on one side only.
    assert.deepEqual(list(diffJson(before, wrap(after))), expected, name);
  }
});

test('judges a plain schema as a response only when told', () => {
  assert.equal(findSchemaRole(before, after), 'unclear');
  assert.deepEqual(list(diffJson(before, after, { responseSchema: true })), expected);
  assert.ok(list(diffJson(before, after)).includes('breaking: Required property added: extra'));
});

test('leaves tool lists alone, also with the option', () => {
  const tools = (inputSchema) => ({ tools: [{ name: 'find', inputSchema }] });
  assert.equal(findSchemaRole(tools(before), tools(after)), 'tools');
  assert.deepEqual(
    diffJson(tools(before), tools(after), { responseSchema: true }),
    diffJson(tools(before), tools(after)),
  );
  assert.equal(findSchemaRole({ type: 'function', function: { name: 'find', parameters: before } }, {}), 'tools');
  assert.equal(findSchemaRole({ tools: [] }, { tools: [] }), 'tools');
  assert.equal(findSchemaRole([], []), 'tools');
});

test('compares the tools in the same request as inputs', () => {
  const request = (value, tools) => ({ tools: [{ type: 'function', function: { name: 'find', parameters: tools } }], response_format: chat(value) });
  const changes = diffJson(request(before, schema({ a: text })), request(after, schema({ a: text, b: text })));
  assert.deepEqual(list(changes), [...expected, 'breaking: Required property added: b'].sort());
});

test('counts a removed field once, and still reports one that became optional', () => {
  const old = schema({ a: text, b: text });
  assert.deepEqual(list(diffJson(chat(old), chat(schema({ a: text })))), ['breaking: Property removed: b']);
  const optional = schema({ a: text, b: text }, { required: ['a'] });
  assert.deepEqual(list(diffJson(chat(old), chat(optional))), ['breaking: No longer guaranteed: b']);
});

test('follows references, as Pydantic writes them', () => {
  const withRef = (status) => ({ $defs: { Status: status }, type: 'object', properties: { status: { $ref: '#/$defs/Status' } }, required: ['status'] });
  assert.deepEqual(
    list(diffJson(withRef(text), withRef({ type: 'integer' }), { responseSchema: true })),
    ['breaking: Output type expanded'],
  );
});

test('reports when the schema is gone or no longer enforced', () => {
  assert.deepEqual(
    list(diffJson({ response_format: chat(before) }, { response_format: { type: 'json_object' } })),
    ['breaking: Response schema removed'],
  );
  assert.deepEqual(list(diffJson({}, { response_format: chat(before) })), ['additive: Response schema added']);
  assert.deepEqual(list(diffJson(chat(before), chat(before, { strict: false }))), ['breaking: Schema no longer enforced']);
  assert.deepEqual(list(diffJson(chat(before, { strict: undefined }), chat(before))), ['additive: Schema now enforced']);
});

test('explains changes in terms of the answer', () => {
  const described = (description) => chat(schema({ a: { type: 'string', description } }), { description });
  const changes = diffJson(described('one'), described('two'));
  assert.equal(new Set(changes.map(({ id }) => id)).size, 2);
  for (const change of changes) {
    assert.equal(explainChange(change), 'The AI reads this text to decide what to write in its answer.');
  }
  for (const change of [...diffJson(chat(before), chat(after)), ...diffJson(chat(before), chat(before, { strict: false }))]) {
    assert.doesNotMatch(explainChange(change), /Calls/);
  }
  const summary = formatMarkdownSummary(changes, { redactionCount: 0, responseSchema: true });
  assert.match(summary, /Judged as:\*\* a response schema/);
});

test('still compares the tools when the request gains or loses its response schema', () => {
  const tools = (inputSchema) => [{ type: 'function', function: { name: 'find', parameters: inputSchema } }];
  const plain = { tools: tools(schema({ a: text })), text: { verbosity: 'low' } };
  const gained = { tools: tools(schema({ b: text })), text: { verbosity: 'low' }, response_format: chat(before) };
  const added = list(diffJson(plain, gained));
  assert.ok(added.includes('breaking: Property removed: a'));
  assert.ok(added.includes('additive: Response schema added'));
  const lost = list(diffJson(gained, { ...plain, response_format: { type: 'json_object' } }));
  assert.ok(lost.includes('breaking: Property removed: b'));
  assert.ok(lost.includes('breaking: Response schema removed'));
  assert.ok(!lost.some((title) => /response_format/.test(title)));
});

test('recognises a saved name and schema without the format around it', () => {
  const inner = (value) => ({ name: 'ticket', strict: true, schema: value });
  assert.deepEqual(list(diffJson(inner(before), inner(after))), expected);
});

test('says when it does not recognise the files', () => {
  assert.equal(findSchemaRole({ status: 'open' }, { status: 'closed' }), 'other');
  assert.equal(findSchemaRole({ generationConfig: { responseSchema: before } }, {}), 'other');
  assert.match(formatMarkdownSummary([], { redactionCount: 0, isUnrecognized: true }), /verdicts can be wrong/);
  assert.doesNotMatch(formatMarkdownSummary([], {}), /redacted from/);
  // In a place we do not know, even beside tools, it would be judged as an input.
  assert.equal(findSchemaRole({ body: { tools: [], response_format: chat(before) } }, {}), 'other');
});

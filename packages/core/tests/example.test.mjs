import assert from 'node:assert/strict';
import test from 'node:test';
import { checkExample } from '../dist/index.js';
import { checkValue } from '../dist/validate.js';

const object = (properties, required = [], rest = {}) => ({ type: 'object', properties, required, ...rest });
const list = (...tools) => ({ tools: tools.map(([name, inputSchema]) => ({ name, inputSchema })) });
const text = { type: 'string' };
const problems = (schema, value) => checkValue(schema, value).problems.map(({ path, message }) => `${path}: ${message}`);

test('a renamed field is reported as missing and as not allowed', () => {
  const result = checkExample(
    list(['search', object({ query: text }, ['query'])]),
    list(['search', object({ text }, ['text'], { additionalProperties: false })]),
    { method: 'tools/call', params: { name: 'search', arguments: { query: 'a' } } },
  );
  assert.equal(result.tool, 'search');
  assert.deepEqual(result.before.problems, []);
  assert.deepEqual(result.after.problems, [
    { path: 'text', message: 'is required, but missing here' },
    { path: 'query', message: 'is not allowed' },
  ]);
});

test('a renamed optional field still fits, but is reported as ignored', () => {
  const result = checkExample(list(['s', object({ query: text })]), list(['s', object({ text })]), { query: 'a' });
  assert.deepEqual(result.before.ignored, []);
  assert.deepEqual(result.after.problems, []);
  assert.deepEqual(result.after.ignored, ['query']);
});

test('reads a tool call in every provider format', () => {
  const tools = list(['s', object({ n: { type: 'integer' } })], ['other', object({})]);
  const calls = [
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 's', arguments: { n: 'x' } } },
    { name: 's', arguments: { n: 'x' } },
    { type: 'tool_use', id: 'a', name: 's', input: { n: 'x' } },
    { type: 'function_call', call_id: 'a', name: 's', arguments: '{"n":"x"}' },
    { id: 'a', type: 'function', function: { name: 's', arguments: '{"n":"x"}' } },
    { role: 'assistant', content: [{ type: 'text', text: 'Hi' }, { type: 'tool_use', name: 's', input: { n: 'x' } }] },
    { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ function: { name: 's', arguments: '{"n":"x"}' } }] } }] },
    { object: 'response', output: [{ type: 'function_call', name: 's', arguments: '{"n":"x"}' }] },
  ];
  for (const call of calls) {
    const result = checkExample(tools, tools, call);
    assert.equal(result.tool, 's', JSON.stringify(call));
    assert.deepEqual(result.after.problems, [{ path: 'n', message: 'is string, but must be integer' }]);
  }
});

test('reads tools in OpenAI and Anthropic format', () => {
  const schema = object({ n: { type: 'integer' } }, ['n']);
  for (const tool of [{ type: 'function', function: { name: 's', parameters: schema } }, { name: 's', input_schema: schema }]) {
    assert.equal(checkExample([tool], [tool], {}).after.problems.length, 1);
  }
});

test('plain arguments need a tool when there are several', () => {
  const tools = list(['a', object({ x: text }, ['x'])], ['b', object({})]);
  assert.deepEqual(checkExample(tools, tools, {}), { status: 'choose-tool', tools: ['a', 'b'] });
  const chosen = checkExample(tools, tools, {}, { tool: 'a' });
  assert.equal(chosen.after.problems.length, 1);
  assert.deepEqual(chosen.tools, ['a', 'b']);
});

test('a removed tool has no result for the new version', () => {
  const result = checkExample(list(['a', object({})]), { tools: [] }, { name: 'a', arguments: {} });
  assert.deepEqual(result.before.problems, []);
  assert.equal(result.after, undefined);
});

test('reads an answer on its own and inside a provider reply', () => {
  const request = (schema) => ({ response_format: { type: 'json_schema', json_schema: { name: 'a', schema } } });
  const before = request(object({ note: text }, ['note']));
  const after = request(object({ summary: text }, ['summary']));
  const answer = JSON.stringify({ note: 'x' });
  const examples = [
    { note: 'x' },
    { role: 'assistant', content: [{ type: 'text', text: answer }] },
    { choices: [{ message: { role: 'assistant', content: answer } }] },
    { object: 'response', output: [{ type: 'reasoning', summary: [] }, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: answer }] }] },
  ];
  for (const example of examples) {
    const result = checkExample(before, after, example);
    assert.equal(result.kind, 'answer');
    assert.deepEqual(result.before.problems, []);
    assert.deepEqual(result.after.problems, [{ path: 'summary', message: 'is required, but missing here' }]);
  }
  assert.equal(checkExample(before, after, { role: 'assistant', content: 'Sorry, no.' }).status, 'cannot-check');
});

test('a default fills in a missing input, but not a missing part of an answer', () => {
  const schema = object({ n: { type: 'integer', default: 1 } }, ['n']);
  const call = checkExample(schema, schema, {});
  assert.deepEqual([call.kind, call.after.problems, call.after.defaulted], ['call', [], ['n']]);
  const answer = checkExample(schema, schema, {}, { responseSchema: true });
  assert.deepEqual([answer.kind, answer.after.problems.length, answer.after.defaulted], ['answer', 1, []]);
});

test('says why something cannot be checked', () => {
  const tools = list(['a', object({})]);
  const call = { type: 'tool_use', name: 'a', input: {} };
  const reason = (example, files = tools) => checkExample(files, files, example).reason;
  assert.match(reason([call, call]), /2 tool calls/);
  assert.match(reason({ ...call, name: 'z' }), /named "z"/);
  assert.match(reason({ jsonrpc: '2.0', id: 1, result: { content: [] } }), /what a tool returned/);
  assert.match(reason({ function: { name: 'a', arguments: '{' } }), /not valid JSON/);
  assert.match(reason({}, { hello: 1 }), /no tool or response schema/);
});

test('explains the option of a union that was meant', () => {
  const nullable = object({ user: { anyOf: [object({ id: { type: 'integer' } }, ['id']), { type: 'null' }] } });
  assert.deepEqual(problems(nullable, { user: { id: 'x' } }), ['user.id: is string, but must be integer']);
  assert.deepEqual(problems(nullable, { user: null }), []);
  assert.deepEqual(problems(nullable, { user: 3 }), ['user: fits none of the 2 allowed options']);
  const tagged = { oneOf: ['a', 'b'].map((kind) => object({ kind: { const: kind }, n: { type: 'integer' } }, ['kind', 'n'])) };
  assert.deepEqual(problems(tagged, { kind: 'b', n: 'x' }), ['n: is string, but must be integer']);
});

test('follows references, also recursive ones', () => {
  const tree = { $ref: '#/$defs/Node', $defs: { Node: object({ name: text, children: { type: 'array', items: { $ref: '#/$defs/Node' } } }, ['name']) } };
  assert.deepEqual(problems(tree, { name: 'a', children: [{ name: 'b' }, { children: [] }] }), ['children[1].name: is required, but missing here']);
  assert.deepEqual(checkValue(tree, { name: 'a', children: [{ name: 'b', extra: 1 }] }).ignored, ['children[0].extra']);
  assert.deepEqual(problems({ $ref: '#' }, 1), []);
});

test('never reports a problem that depends on a rule it did not check', () => {
  const date = { type: 'string', format: 'date' };
  assert.deepEqual(checkValue(date, 'x'), { problems: [], ignored: [], defaulted: [], unchecked: ['format'] });
  assert.deepEqual(problems({ not: date }, 'x'), []);
  assert.deepEqual(problems({ oneOf: [date, { type: 'string', format: 'email' }] }, 'x'), []);
  assert.deepEqual(checkValue({ $ref: 'https://example.com/a.json' }, 1).unchecked, ['$ref']);
  assert.deepEqual(checkValue({ type: 'string', pattern: '(?P<a>x)' }, 'x').unchecked, ['pattern']);
});

test('fields described by any part of a schema are not called ignored', () => {
  const ignored = (schema) => checkValue(schema, { a: 1, b: 2 }).ignored;
  const a = object({ a: {} });
  const b = object({ b: {} });
  assert.deepEqual(ignored(a), ['b']);
  assert.deepEqual(ignored({ allOf: [a, b] }), []);
  assert.deepEqual(ignored({ anyOf: [a, b] }), []);
  assert.deepEqual(ignored({ type: 'object' }), []);
  assert.deepEqual(ignored(object({ a: {} }, [], { additionalProperties: { type: 'integer' } })), []);
});

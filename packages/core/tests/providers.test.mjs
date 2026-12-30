import assert from 'node:assert/strict';
import test from 'node:test';
import { checkProviders, formatMarkdownSummary } from '../src/index.ts';

const schema = (extra = {}) => ({ type: 'object', properties: { id: { type: 'string' } }, ...extra });
const tool = (name, inputSchema = schema()) => ({ name, inputSchema });
const summary = (warnings) => warnings.map(({ rule, providers, findings }) => [
  rule, providers.join(), findings.map(({ tool, detail }) => [tool, detail].filter(Boolean).join(':')).join(' '),
]);
const check = (...tools) => summary(checkProviders({ tools }));

test('accepts an ordinary tool list in every supported format', () => {
  const lists = [
    { tools: [tool('a'), tool('b-2_C')] },
    { jsonrpc: '2.0', id: 1, result: { tools: [tool('a')] } },
    [{ name: 'a', input_schema: schema() }],
    [{ type: 'function', function: { name: 'a', parameters: schema() } }, { type: 'web_search' }, { type: 'web_search' }],
  ];
  for (const list of lists) assert.deepEqual(checkProviders(list), []);
});

test('warns about each known provider rule', () => {
  for (const key of ['oneOf', 'anyOf', 'allOf']) {
    assert.deepEqual(check(tool('a', schema({ [key]: [{ required: ['id'] }] }))), [['root-union', 'Anthropic,OpenAI', `a:${key}`]]);
  }
  assert.deepEqual(check(tool('files.read'), tool('ok')), [['tool-name', 'Anthropic,OpenAI', 'files.read']]);
  assert.deepEqual(check(tool('x'.repeat(128))), []);
  assert.equal(check(tool('x'.repeat(129)))[0][0], 'tool-name');
  assert.deepEqual(check(tool('a'), tool('a')), [['duplicate-name', 'Anthropic', 'a']]);
  assert.deepEqual(
    check(tool('a', schema({ properties: { $filter: { type: 'string' } } }))),
    [['property-key', 'Anthropic', 'a:$filter']],
  );
  assert.deepEqual(check(tool('a', schema({ properties: { ['x'.repeat(65)]: {} } })))[0][0], 'property-key');

  const many = (count) => Array.from({ length: count }, (_, index) => tool(`t${index}`));
  assert.deepEqual(check(...many(128)), []);
  assert.deepEqual(check(...many(129)), [['too-many-tools', 'OpenAI', '129 tools']]);
});

test('reads the same rules in OpenAI and Anthropic formats', () => {
  const union = schema({ anyOf: [{}] });
  assert.equal(checkProviders([{ type: 'function', function: { name: 'a', parameters: union } }])[0].rule, 'root-union');
  assert.equal(checkProviders([{ name: 'a', input_schema: union }])[0].rule, 'root-union');
});

test('does not warn about data, outputs, nested unions or doubtful rules', () => {
  const nested = schema({ properties: { a: { anyOf: [{ type: 'string' }, { type: 'null' }] } } });
  const nestedName = schema({ properties: { meta: { type: 'object', properties: { 'og:title': {} } } } });
  const data = schema({ default: { properties: { 'a b': {} } }, examples: [{ properties: { 'a b': {} } }] });
  const namedLikeKeyword = schema({ properties: { anyOf: { type: 'string' }, properties: { type: 'string' } } });
  // A published test suggests that providers accept these.
  const doubtful = schema({ properties: { list: { type: 'array' }, pair: { type: 'array', items: [{ type: 'number' }] } } });
  for (const each of [nested, nestedName, data, namedLikeKeyword, doubtful]) assert.deepEqual(check(tool('a', each)), []);
  assert.deepEqual(check({ ...tool('a'), outputSchema: { type: 'object', anyOf: [{}] } }), []);
  for (const other of [null, 'x', [], {}, { tools: ['hammer'] }, { tools: [{ name: 'big hammer' }] }, { type: 'object', anyOf: [{}] }]) {
    assert.deepEqual(checkProviders(other), []);
  }
});

test('marks what the change introduced and lists it first', () => {
  const before = { tools: [tool('old.name'), tool('a')] };
  const after = { tools: [tool('old.name'), tool('a'), tool('new.name')] };
  assert.deepEqual(checkProviders(after, before)[0].findings, [
    { tool: 'new.name', isNew: true },
    { tool: 'old.name', isNew: false },
  ]);
  // Going from 130 to 131 tools is not a new problem.
  const many = (count) => Array.from({ length: count }, (_, index) => tool(`t${index}`));
  assert.equal(checkProviders(many(131), many(130))[0].findings[0].isNew, false);
  assert.equal(checkProviders(many(131), many(128))[0].findings[0].isNew, true);
});

test('adds warnings below the diff, shortened and safe for Markdown', () => {
  const tools = Array.from({ length: 8 }, (_, index) => tool(`x.${index}`));
  const text = formatMarkdownSummary([], {
    redactionCount: 0,
    providerWarnings: checkProviders({ tools: [...tools, tool('a|b\n# c')] }, { tools }),
  });
  assert.ok(text.indexOf('### Provider warnings') > text.indexOf('No semantic changes detected'));
  assert.match(text, /do not fail the check/);
  assert.match(text, /\| Anthropic, OpenAI \| .*`a\\\|b # c` \(new\), `x\.0`, .* and 4 more \|/);
  assert.ok(!formatMarkdownSummary([], { redactionCount: 0, providerWarnings: [] }).includes('Provider'));

  const secret = checkProviders({ tools: [tool('dev@example.com')] });
  assert.ok(!formatMarkdownSummary([], { redactionCount: 0, providerWarnings: secret }).includes('dev@example.com'));
});

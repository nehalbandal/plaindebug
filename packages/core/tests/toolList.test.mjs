import assert from 'node:assert/strict';
import test from 'node:test';
import { diffJson, explainChange, findIncompleteLists, formatMarkdownSummary } from '../src/index.ts';

const properties = { id: { type: 'string' } };
const good = { type: 'object', properties };
const tool = (outputSchema, name = 't') => ({ name, inputSchema: { type: 'object' }, ...(outputSchema && { outputSchema }) });
const found = (before, after) => diffJson({ tools: before }, { tools: after }).map(({ category, title }) => `${category}: ${title}`);
const rejected = 'breaking: Output schema without type "object"';

// Checked on 2026-12-30 with @modelcontextprotocol/sdk 1.32.3 and @modelcontextprotocol/client
// 2.6.0: over MCP 2025-11-25 each of these made listTools() fail for the whole list.
test('blocks an output schema that makes apps reject the whole list', () => {
  assert.deepEqual(found([tool(good)], [tool({ properties })]), [rejected]);
  assert.deepEqual(found([tool({ type: 'object' })], [tool({})]), [rejected]);
  assert.deepEqual(found([tool({ type: 'object' })], [tool({ type: 'array' })]), [rejected]);
  assert.deepEqual(found([tool({ type: 'object' })], [tool({ type: ['object', 'null'] })]), [rejected]);
  assert.ok(found([tool()], [tool({ properties })]).includes(rejected));
  assert.deepEqual(found([], [tool({ properties })]), ['additive: Tool added: t', rejected]);
});

test('blocks a type that moved behind a reference or an option', () => {
  assert.deepEqual(found([tool(good)], [tool({ $ref: '#/$defs/R', $defs: { R: good } })]), [rejected]);
  assert.deepEqual(found([tool(good)], [tool({ anyOf: [good] })]), [rejected]);
});

test('does not report an output schema that is fine or was already refused', () => {
  assert.deepEqual(found([tool()], [tool(good), tool(undefined, 'b')]).filter((title) => title === rejected), []);
  assert.deepEqual(found([tool({ properties })], [tool({ properties })]), []);
  assert.ok(!found([tool({ properties })], [tool(good)]).some((title) => title.startsWith('breaking')));
  // An input that happens to be called outputSchema is not one.
  const named = (schema) => ({ name: 't', inputSchema: { type: 'object', properties: { outputSchema: schema } } });
  assert.ok(!found([named(good)], [named({ properties })]).includes(rejected));
  assert.deepEqual(diffJson({}, {}), []);
});

test('blocks an input schema that makes apps reject the whole list, in every MCP version', () => {
  const input = (inputSchema) => ({ name: 't', inputSchema });
  const title = 'breaking: Input schema without type "object"';
  const saved = { resultType: 'complete', ttlMs: 0, cacheScope: 'private' };
  for (const bad of [{ properties }, { $ref: '#/$defs/R', $defs: { R: good } }]) {
    assert.deepEqual(found([input(good)], [input(bad)]), [title]);
    assert.deepEqual(diffJson({ ...saved, tools: [input(good)] }, { ...saved, tools: [input(bad)] }).length, 1);
    assert.deepEqual(found([], [input(bad)]), ['additive: Tool added: t', title]);
    assert.deepEqual(found([input(bad)], [input(bad)]), []);
  }
  // Only MCP has this rule: the other formats use other names.
  assert.deepEqual(diffJson([], [{ name: 't', input_schema: { properties } }]).map(({ title }) => title), ['Tool added: t']);
});

test('allows any output schema only when every app supports MCP 2026-07-28', () => {
  const show = (changes) => changes.map(({ category, title }) => `${category}: ${title}`);
  const list = (schema, extra) => ({ ...extra, tools: [tool(schema)] });
  const array = { type: 'array' };
  const newer = { mcpVersion: '2026-07-28' };
  assert.deepEqual(show(diffJson({ tools: [] }, list(array), newer)), ['additive: Tool added: t']);
  assert.deepEqual(diffJson({ tools: [] }, list(array), { mcpVersion: '2025-11-25' }), diffJson({ tools: [] }, list(array)));
  // Code that reads the result still breaks when its shape changes.
  assert.deepEqual(show(diffJson(list({ type: 'object' }), list(array), newer)), ['breaking: Output type expanded']);
  // Inputs must be an object in every version.
  const input = { tools: [{ name: 't', inputSchema: { properties } }] };
  assert.ok(show(diffJson({ tools: [] }, input, newer)).includes('breaking: Input schema without type "object"'));

  // How the list was saved adds a hint but never changes the verdict.
  for (const extra of [{ resultType: 'complete' }, { ttlMs: 0 }, { cacheScope: 'private' }]) {
    const saved = diffJson({ tools: [] }, list(array, extra)).find(({ category }) => category === 'breaking');
    assert.equal(saved.title, `${rejected.slice(10)} in a list saved over MCP 2026-07-28`);
    assert.match(explainChange(saved), /save the list again over 2025-11-25/);
    assert.ok(!show(diffJson({ tools: [] }, list(array, extra), newer)).some((title) => title.startsWith('breaking')));
  }
  assert.ok(!formatMarkdownSummary([], { redactionCount: 0, mcpVersion: '2025-11-25' }).includes('Checked for'));
  assert.match(formatMarkdownSummary([], { redactionCount: 0, ...newer }), /Checked for:\*\* apps that support MCP 2026-07-28/);
});

test('uses the same path as the rest of the diff in every format', () => {
  const paths = (wrap) => diffJson(wrap([tool(good)]), wrap([tool({ properties })])).map(({ path }) => path);
  assert.deepEqual(paths((tools) => tools), ['tools.t.outputSchema.type']);
  assert.deepEqual(paths((tools) => ({ tools })), ['tools.t.outputSchema.type']);
  assert.deepEqual(paths((tools) => ({ jsonrpc: '2.0', id: 1, result: { tools } })), ['result.tools.t.outputSchema.type']);
});

test('finds lists that are only one page', () => {
  const whole = { tools: [tool()] };
  const page = { ...whole, nextCursor: 'abc' };
  assert.deepEqual(findIncompleteLists(whole, whole), []);
  assert.deepEqual(findIncompleteLists(page, whole), ['baseline']);
  assert.deepEqual(findIncompleteLists(page, { result: page }), ['baseline', 'candidate']);
  assert.deepEqual(findIncompleteLists(undefined, page), ['candidate']);
  for (const nextCursor of [null, '']) assert.deepEqual(findIncompleteLists(whole, { ...whole, nextCursor }), []);
  // Other paged data is not a tool list.
  for (const other of [null, 'x', [], { nextCursor: 'abc' }, { resources: [], nextCursor: 'abc' }]) {
    assert.deepEqual(findIncompleteLists(other, other), []);
  }
});

test('puts the note about incomplete lists above the changes', () => {
  const report = (incompleteLists) => formatMarkdownSummary([], { redactionCount: 0, incompleteLists });
  assert.ok(!report([]).includes('incomplete'));
  assert.match(report(['candidate']), /The candidate tool list is incomplete[^]*\| Category/);
  assert.match(report(['baseline', 'candidate']), /Both tool lists are incomplete/);
});

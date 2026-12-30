import assert from 'node:assert/strict';
import test from 'node:test';
import { diffJson, explainChange } from '../src/index.ts';

const tool = (side, schema, extra = {}) => ({ tools: [{ name: 'find', inputSchema: { type: 'object' }, [side]: { type: 'object', ...schema }, ...extra }] });
const explain = (before, after) => diffJson(before, after).map((change) => `${change.title} — ${explainChange(change)}`);
const field = (side, schema) => tool(side, { properties: { a: schema } });

test('the same edit is explained from the caller side for inputs and the reader side for outputs', () => {
  const edits = [
    [{ type: 'string', enum: ['x', 'y'] }, { type: 'string', enum: ['x', 'z'] }],
    [{ type: 'string' }, { type: ['string', 'null'] }],
    [{ type: 'integer', maximum: 5 }, { type: 'integer', maximum: 9 }],
  ];
  const all = (side) => edits.flatMap(([before, after]) => explain(field(side, before), field(side, after)));
  assert.deepEqual(all('inputSchema'), [
    'Enum value removed: y — Calls that use this value can now be rejected.',
    'Enum value added: z — Calls that worked before are still accepted.',
    'Accepted type expanded — Calls that worked before are still accepted.',
    'Limit loosened: maximum — Calls that worked before are still accepted.',
  ]);
  assert.deepEqual(all('outputSchema'), [
    'Enum value removed: y — Results are more limited than before, so code that reads them should still work.',
    'Enum value added: z — Code that handles only the old values may not expect this one.',
    'Output type expanded — Code that reads the result may get something it does not expect.',
    'Limit loosened: maximum — Code that reads the result may get something it does not expect.',
  ]);
});

test('a removed field is explained for each side', () => {
  const gone = (side) => explain(field(side, { type: 'string' }), tool(side, { properties: {} }));
  assert.deepEqual(gone('inputSchema'), ['Property removed: a — Calls that still send it can be rejected, or the value ignored.']);
  assert.deepEqual(gone('outputSchema'), ['Property removed: a — Code that reads this field will no longer find it.']);
});

test('every breaking and additive change has its own explanation', () => {
  const schemas = [
    {}, { type: 'object' },
    { properties: { a: { type: 'string' } } },
    { properties: { a: { type: 'string', default: 'x' } }, required: ['a'] },
    { properties: { a: { type: 'string' } }, required: ['a'] },
    { properties: { a: {} } },
    { properties: { a: { type: 'integer', minimum: 1, enum: [1, 2] } }, additionalProperties: false },
    { properties: { a: { type: 'number', minimum: 2, enum: [2, 3] }, b: { type: 'string' } }, additionalProperties: { type: 'string' } },
    { properties: { a: { anyOf: [{ type: 'string' }, { type: 'null' }] } } },
    { properties: { a: { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }] } } },
  ];
  const hints = [{}, ...['readOnlyHint', 'idempotentHint'].map((hint) => ({ [hint]: true })), { destructiveHint: false }];
  const documents = ['inputSchema', 'outputSchema'].flatMap((side) => schemas.map((schema) => tool(side, schema)));
  documents.push(...hints.map((annotations) => tool('inputSchema', {}, { annotations })));
  documents.push({ tools: [] }, { tools: [{ name: 'other', inputSchema: {} }] }, { tools: [{ name: 'find' }] });

  const general = ['breaking', 'additive'].map((category) => explainChange({ id: '', path: '', title: 'Unknown', category }));
  const titles = new Set();
  for (const before of documents) {
    for (const after of documents) {
      for (const change of diffJson(before, after)) {
        titles.add(change.title);
        const why = explainChange(change);
        if (change.category === 'metadata') continue;
        assert.ok(!general.includes(why), change.title);
        // "Can now be rejected" beside "Additive", or the reverse, would contradict the badge.
        if (/can now be rejected|will fail/.test(why)) assert.equal(change.category, 'breaking', change.title);
        if (/still (work|accepted)|should still/.test(why)) assert.equal(change.category, 'additive', change.title);
      }
    }
  }
  assert.ok(titles.size >= 30, `only ${titles.size} titles covered`);
});

test('explains wording, and says when a change was not judged', () => {
  const described = (description) => ({ tools: [{ name: 'find', inputSchema: {}, ...description }] });
  const why = 'An AI reads this text to decide when and how to use the tool.';
  assert.deepEqual(explain(described({ description: 'a' }), described({ description: 'b' })), [`Description changed — ${why}`]);
  assert.deepEqual(explain(described({}), described({ description: 'b' })), [`Key added: description — ${why}`]);
  assert.deepEqual(explain(described({ title: 'a' }), described({ title: 'b' })), ['Value changed — Our rules do not judge this change, so check it yourself.']);
});

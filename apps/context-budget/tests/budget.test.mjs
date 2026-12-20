import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateBudget,
  estimateTokens,
  getTrimSuggestions,
  minifyJsonSavings,
  parseToolBreakdown,
  topContributors,
} from '../src/budget.ts';
import { SAMPLE_BUCKETS } from '../src/sample.ts';

test('local estimator distinguishes prose and JSON and applies conservative margin', () => {
  const prose = 'one two three';
  const json = '[1,2,3]';
  const balancedProse = estimateTokens(prose, 'balanced', 'prose');
  const balancedJson = estimateTokens(json, 'balanced', 'json');
  assert.ok(balancedJson > balancedProse);
  assert.equal(estimateTokens(prose, 'conservative', 'prose'), Math.ceil(balancedProse * 1.15));
});

test('parses MCP tool arrays and tools-list envelopes with per-tool costs', () => {
  const tools = [
    { name: 'lookup', description: 'Find a record.', inputSchema: { type: 'object' } },
    { name: 'update', description: 'Update a record.', inputSchema: { type: 'object' } },
  ];
  assert.deepEqual(parseToolBreakdown(JSON.stringify(tools)).map((tool) => tool.name), ['lookup', 'update']);
  const envelope = parseToolBreakdown(JSON.stringify({ jsonrpc: '2.0', result: { tools } }));
  assert.deepEqual(envelope.map((tool) => tool.name), ['lookup', 'update']);
  assert.ok(envelope.every((tool) => tool.tokens > 0 && tool.descriptionTokens > 0));
  assert.deepEqual(parseToolBreakdown('{broken json'), []);
});

test('sample includes a description that crosses the actionable trim threshold', () => {
  const toolBucket = SAMPLE_BUCKETS.find((bucket) => bucket.id === 'tools');
  assert.ok(toolBucket);
  const tools = parseToolBreakdown(toolBucket.content);
  assert.equal(tools.length, 5);
  assert.ok(tools.some((tool) => tool.descriptionTokens > 120));
});

test('calculates output reserve, remaining and overflow and estimates minify savings', () => {
  assert.deepEqual(calculateBudget(128_000, 4_096, 14_820), {
    inputBudget: 123_904,
    used: 14_820,
    remaining: 109_084,
    overflow: 0,
    percent: 12,
  });
  assert.deepEqual(calculateBudget(100, 25, 90), {
    inputBudget: 75,
    used: 90,
    remaining: 0,
    overflow: 15,
    percent: 120,
  });
  const pretty = JSON.stringify({ tools: [{ name: 'lookup', description: 'Find records.' }] }, null, 2);
  const result = minifyJsonSavings(pretty);
  assert.ok(result.minified);
  assert.ok(result.savings > 0);
  assert.equal(JSON.parse(result.minified).tools[0].name, 'lookup');
});

test('triggers large bucket, long tool description, minification and history rules', () => {
  const toolsJson = JSON.stringify({
    tools: [{
      name: 'search',
      description: 'verbose description '.repeat(60),
      inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
    }],
  }, null, 2);
  const buckets = [
    { id: 'tools', name: 'Tool Declarations', kind: 'json', color: '#000', content: toolsJson, enabled: true },
    { id: 'history', name: 'Conversation History', kind: 'prose', color: '#000', content: 'history '.repeat(500), enabled: true },
    { id: 'system', name: 'System Prompt', kind: 'prose', color: '#000', content: 'system '.repeat(20), enabled: true },
  ];
  const costs = [
    { bucket: buckets[0], tokens: 500, share: 50 },
    { bucket: buckets[1], tokens: 450, share: 45 },
    { bucket: buckets[2], tokens: 50, share: 5 },
  ];
  const toolsByBucket = new Map([['tools', [{
    name: 'search',
    tokens: 500,
    descriptionTokens: 140,
  }]]]);
  const suggestions = getTrimSuggestions(costs, toolsByBucket, 'balanced');
  const ids = suggestions.map((suggestion) => suggestion.id);

  assert.ok(ids.includes('tools-share'));
  assert.ok(ids.includes('history-share'));
  assert.ok(ids.includes('history-window'));
  assert.ok(ids.includes('tool-description-search'));
  assert.ok(ids.includes('minify-tools'));
});

test('top contributors report their share of used input, not unused window capacity', () => {
  const contributors = topContributors([
    { bucket: { id: 'system', name: 'System', kind: 'prose', color: 'system', content: '', enabled: true }, tokens: 25, share: 25 },
    { bucket: { id: 'history', name: 'History', kind: 'prose', color: 'history', content: '', enabled: true }, tokens: 75, share: 75 },
  ], new Map(), 100);
  assert.deepEqual(contributors.map((item) => item.percent), [75, 25]);
});

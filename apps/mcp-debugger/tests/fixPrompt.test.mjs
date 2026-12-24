import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFixPrompt } from '../src/utils/fixPrompt.ts';

test('builds a deterministic compatibility-focused prompt from lint findings', () => {
  const findings = [
    {
      id: 'depth-search',
      rule: 'schema.deep-nesting',
      toolName: 'search',
      path: 'search.inputSchema',
      message: 'Schema nesting depth is 5.',
      severity: 'info',
      estimatedTokenImpact: 0,
    },
  ];
  const prompt = buildFixPrompt(findings);

  assert.equal(prompt, buildFixPrompt(findings));
  assert.match(prompt, /Rule ID: schema\.deep-nesting/);
  assert.match(prompt, /Tool name: search/);
  assert.match(prompt, /Path: search\.inputSchema/);
  assert.match(prompt, /Message: Schema nesting depth is 5\./);
  assert.match(prompt, /Preserve backward compatibility/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFacts } from './check-provider-docs.mjs';

// Shortened copies of the real pages. A neighbour with other limits follows each part we read.
const anthropic = '| `type` | x |\n| `name` | The name of the tool. Must match the regex `^[a-zA-Z0-9_-]{1,128}$`. |\n';
const openai = `components:
  schemas:
    CreateChatCompletionRequest:
      allOf:
        - type: object
          properties:
            stop:
              maxItems: 4
            functions:
              type: array
              maxItems: 128
              items:
                $ref: x
    FunctionObject:
      properties:
        name:
          description: The name of the function. Must be a-z, with a maximum
            length of 64.
    ToolsArray:
      type: array
      items:
        $ref: x
    FunctionToolParam:
      properties:
        name:
          type: string
          maxLength: 128
          pattern: ^[a-zA-Z0-9_-]+$
        description:
          maxLength: 9
    Other:
      maxItems: 7
`;
const problems = (texts) => checkFacts({ anthropic, openai, ...texts })
  .filter(({ status }) => status !== 'same')
  .map(({ what, status, found }) => [what, status, found]);

test('passes while the docs say what the rules rely on', () => {
  assert.deepEqual(problems({}), []);
  assert.deepEqual(problems({ openai: openai.replaceAll('\n', '\r\n') }), []);
});

test('reports a changed value', () => {
  assert.deepEqual(problems({ anthropic: anthropic.replace('128', '64') }), [
    ['Anthropic: tool name pattern', 'changed', '^[a-zA-Z0-9_-]{1,64}$'],
  ]);
  assert.deepEqual(problems({ openai: openai.replace('length of 64', 'length of 128') }), [
    ['OpenAI Chat Completions API: longest tool name', 'changed', '128'],
  ]);
  assert.deepEqual(problems({ openai: openai.replace('maxItems: 128', 'maxItems: 256') }), [
    ['OpenAI Chat Completions API: most tools', 'changed', '256'],
  ]);
  assert.deepEqual(problems({ openai: openai.replace('ToolsArray:\n', 'ToolsArray:\n      maxItems: 512\n') }), [
    ['OpenAI Responses API: most tools', 'changed', '512'],
  ]);
});

test('reports text that has moved instead of passing', () => {
  const results = checkFacts({ anthropic: '<html>Moved</html>', openai: '' });
  assert.ok(results.length > 0 && results.every(({ status }) => status === 'missing'));
});

// Checks that the public docs still say what the provider warnings rely on.
// Runs weekly (.github/workflows/provider-docs.yml). Sends nothing but plain page requests.
import { fileURLToPath } from 'node:url';

export const pages = {
  anthropic: 'https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools.md',
  openai: 'https://raw.githubusercontent.com/openai/openai-openapi/master/openapi.yaml',
};

// Returns the part of a YAML file under one key, given the key with its indentation.
function yamlBlock(text, key) {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf(`${key}:`);
  if (start < 0) return undefined;
  const indent = key.search(/\S/);
  const length = lines.slice(start + 1).findIndex((line) => line.trim() && line.search(/\S/) <= indent);
  return lines.slice(start + 1, length < 0 ? undefined : start + 1 + length).join('\n');
}

const toolName = (spec) => yamlBlock(yamlBlock(spec, '    FunctionToolParam') ?? '', '        name');

// `read` returns undefined when the text is no longer where we expect it.
const facts = [
  {
    rule: 'tool-name',
    page: 'anthropic',
    what: 'Anthropic: tool name pattern',
    expected: '^[a-zA-Z0-9_-]{1,128}$',
    read: (text) => text.match(/^\| `name` \|.*?regex `([^`]+)`/m)?.[1],
  },
  {
    rule: 'tool-name',
    page: 'openai',
    what: 'OpenAI Responses API: tool name pattern',
    expected: '^[a-zA-Z0-9_-]+$',
    read: (text) => toolName(text)?.match(/^ *pattern: (.+)$/m)?.[1],
  },
  {
    rule: 'tool-name',
    page: 'openai',
    what: 'OpenAI Responses API: longest tool name',
    expected: '128',
    read: (text) => toolName(text)?.match(/^ *maxLength: (\d+)$/m)?.[1],
  },
  {
    rule: 'tool-name',
    page: 'openai',
    what: 'OpenAI Chat Completions API: longest tool name',
    expected: '64',
    read: (text) => yamlBlock(text, '    FunctionObject')?.match(/maximum\s+length\s+of\s+(\d+)/)?.[1],
  },
  {
    rule: 'too-many-tools',
    page: 'openai',
    what: 'OpenAI Chat Completions API: most tools',
    expected: '128',
    read: (text) => yamlBlock(yamlBlock(text, '    CreateChatCompletionRequest') ?? '', '            functions')
      ?.match(/^ *maxItems: (\d+)$/m)?.[1],
  },
  {
    rule: 'too-many-tools',
    page: 'openai',
    what: 'OpenAI Responses API: most tools',
    expected: 'no limit given',
    read: (text) => {
      const tools = yamlBlock(text, '    ToolsArray');
      return tools && (tools.match(/^ *maxItems: (\d+)$/m)?.[1] ?? 'no limit given');
    },
  },
];

/** Compares the pages, given as { anthropic, openai } text, with what our rules rely on. */
export function checkFacts(texts) {
  return facts.map(({ rule, page, what, expected, read }) => {
    const found = read(texts[page]);
    const status = found === undefined ? 'missing' : found === expected ? 'same' : 'changed';
    return { rule, page, what, expected, found, status };
  });
}

async function download(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      if (attempt === 3) throw new Error(`Could not load ${url}: ${error.message}`, { cause: error });
      await new Promise((done) => setTimeout(done, attempt * 5_000));
    }
  }
}

async function main() {
  const [anthropic, openai] = await Promise.all([download(pages.anthropic), download(pages.openai)]);
  const results = checkFacts({ anthropic, openai });
  for (const { rule, page, what, expected, found, status } of results) {
    if (status === 'same') console.log(`ok       ${what}: ${found}`);
    if (status === 'changed') console.error(`CHANGED  ${what}: was ${expected}, now ${found} (rule ${rule}, ${pages[page]})`);
    if (status === 'missing') console.error(`MISSING  ${what}: not found where it used to be (rule ${rule}, ${pages[page]})`);
  }
  if (results.every(({ status }) => status === 'same')) return;
  console.error('\nSee "When the weekly check fails" in docs/problems/provider-refusals.md.');
  process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`${error.message}\nNothing was compared. If the page has moved, update its address in scripts/check-provider-docs.mjs.`);
    process.exitCode = 1;
  });
}

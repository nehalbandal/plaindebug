import type { JsonValue, ProviderFinding, ProviderRule, ProviderWarning } from './types.ts';

// Tool definitions that follow the MCP standard but that a provider is likely to refuse.
// The rules come from published evidence, not from calls to the providers, so they only warn.
// Before adding a rule, read docs/problems/provider-refusals.md.

type Schema = { [key: string]: JsonValue };
type Finding = Omit<ProviderFinding, 'isNew'>;

const isRecord = (value: JsonValue | undefined): value is Schema =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// One developer sent 21,812 public tool lists to the real APIs in October 2026.
const publishedTest = 'https://dev.to/sultan57git/your-mcp-servers-tool-list-can-be-refused-before-the-model-sees-it-the-rules-three-ai-apis-1e2l';
const checked = '2026-12-29';

const rules: Record<ProviderRule, Omit<ProviderWarning, 'rule' | 'findings'>> = {
  'root-union': {
    providers: ['Anthropic', 'OpenAI'],
    problem: 'oneOf, anyOf or allOf at the top level of the input schema',
    fix: 'Move the rule into the description and check it in your server',
    sources: ['https://github.com/github/github-mcp-server/issues/3126', publishedTest],
    checked,
  },
  'tool-name': {
    providers: ['Anthropic', 'OpenAI'],
    problem: 'Tool name has characters other than letters, digits, _ and -',
    fix: 'Rename the tool. Some clients replace dots for you, but not all do',
    sources: ['https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools', publishedTest],
    checked,
  },
  'too-many-tools': {
    providers: ['OpenAI'],
    problem: 'More than 128 tools in one list',
    fix: 'Split the server, or let users turn groups of tools off',
    sources: [publishedTest],
    checked,
  },
  'duplicate-name': {
    providers: ['Anthropic'],
    problem: 'Two tools have the same name',
    fix: 'Give each tool its own name',
    sources: [publishedTest],
    checked,
  },
  'property-key': {
    providers: ['Anthropic'],
    problem: 'Input field name is over 64 characters, or has characters other than letters, digits, _, . and -',
    fix: 'Rename the field',
    sources: ['https://github.com/microsoft/powerplatform-build-tools/issues/1483', publishedTest],
    checked,
  },
};
const ruleOrder = Object.keys(rules) as ProviderRule[];

const inputKeys = ['inputSchema', 'input_schema', 'parameters'];
const definition = (tool: Schema) => isRecord(tool.function) ? tool.function : tool;
const inputSchema = (tool: Schema) =>
  inputKeys.map((key) => definition(tool)[key]).find((schema) => isRecord(schema)) as Schema | undefined;

function findTools(document: JsonValue): Schema[] {
  const result = isRecord(document) ? document.result : undefined;
  const list = [document, isRecord(document) ? document.tools : undefined, isRecord(result) ? result.tools : undefined]
    .find((value) => Array.isArray(value));
  const tools = Array.isArray(list) ? list.filter(isRecord) : [];
  // Other JSON may also have a "tools" list, so at least one must take inputs.
  return tools.some(inputSchema) ? tools : [];
}

// Visits every place that holds a schema, so that data under "default" or "examples" is not judged.
function visitSchemas(schema: JsonValue | undefined, visit: (schema: Schema) => void) {
  if (!isRecord(schema)) return;
  visit(schema);
  for (const key of ['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']) {
    const named = schema[key];
    if (isRecord(named)) Object.values(named).forEach((child) => visitSchemas(child, visit));
  }
  for (const key of ['anyOf', 'oneOf', 'allOf', 'prefixItems', 'items', 'additionalProperties', 'not', 'if', 'then', 'else', 'contains']) {
    [schema[key]].flat().forEach((child) => visitSchemas(child, visit));
  }
}

function findProblems(document: JsonValue): Map<ProviderRule, Finding[]> {
  const found = new Map<ProviderRule, Finding[]>();
  const add = (rule: ProviderRule, finding: Finding) => {
    const list = found.get(rule) ?? [];
    if (!list.some((other) => other.tool === finding.tool && other.detail === finding.detail)) list.push(finding);
    found.set(rule, list);
  };
  const tools = findTools(document);
  if (tools.length > 128) add('too-many-tools', { detail: `${tools.length} tools` });

  const names = new Set<string>();
  for (const item of tools) {
    const { name } = definition(item);
    // Built-in tools such as { type: 'web_search' } are defined by the provider.
    if (typeof name !== 'string') continue;
    if (!/^[A-Za-z0-9_-]+$/.test(name)) add('tool-name', { tool: name });
    if (names.has(name)) add('duplicate-name', { tool: name });
    names.add(name);

    const schema = inputSchema(item);
    for (const key of ['oneOf', 'anyOf', 'allOf']) {
      if (Array.isArray(schema?.[key])) add('root-union', { tool: name, detail: key });
    }
    visitSchemas(schema, ({ properties }) => {
      if (!isRecord(properties)) return;
      for (const key of Object.keys(properties)) {
        if (!/^[A-Za-z0-9_.-]{1,64}$/.test(key)) add('property-key', { tool: name, detail: key });
      }
    });
  }
  return found;
}

/** Warns about tools that a provider is likely to refuse. With a baseline, marks which are new. */
export function checkProviders(document: JsonValue, baseline?: JsonValue): ProviderWarning[] {
  const found = findProblems(document);
  const before = baseline === undefined ? undefined : findProblems(baseline);
  return ruleOrder.flatMap((rule) => {
    const findings = found.get(rule);
    if (!findings) return [];
    const known = before?.get(rule) ?? [];
    // A finding about the whole list has no tool, and its count may change without being new.
    const isKnown = ({ tool, detail }: Finding) =>
      known.some((other) => other.tool === tool && (tool === undefined || other.detail === detail));
    const marked = before ? findings.map((finding) => ({ ...finding, isNew: !isKnown(finding) })) : findings;
    const ordered = [...marked].sort((a: ProviderFinding, b: ProviderFinding) => Number(b.isNew ?? false) - Number(a.isNew ?? false));
    return [{ rule, ...rules[rule], findings: ordered }];
  });
}

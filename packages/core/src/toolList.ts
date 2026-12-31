import type { DiffChange, JsonValue, McpVersion, ToolListSide } from './types.ts';

/** The values of `DiffOptions.mcpVersion`, with the default first. */
export const mcpVersions: readonly McpVersion[] = ['2025-11-25', '2026-07-28'];

type JsonObject = { [key: string]: JsonValue };

const isRecord = (value: JsonValue | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// A tool list is saved as a JSON-RPC response, as its result, or as a bare array.
export function findToolList(document: JsonValue): { tools: JsonValue[]; path: string; page?: JsonObject } | undefined {
  // Named `tools` like in the diff, so that paths read the same in every format.
  if (Array.isArray(document)) return { tools: document, path: 'tools' };
  if (!isRecord(document)) return undefined;
  if (Array.isArray(document.tools)) return { tools: document.tools, path: 'tools', page: document };
  const { result } = document;
  if (isRecord(result) && Array.isArray(result.tools)) {
    return { tools: result.tools, path: 'result.tools', page: result };
  }
  return undefined;
}

/**
 * Says which of the two files hold only one page of a longer tool list. MCP servers can send
 * their tools in pages, and `nextCursor` means that more may follow.
 */
export function findIncompleteLists(baseline: JsonValue | undefined, candidate: JsonValue | undefined): ToolListSide[] {
  const isIncomplete = (document: JsonValue | undefined) => {
    const cursor = document === undefined ? undefined : findToolList(document)?.page?.nextCursor;
    // Some servers send null or an empty text on the last page.
    return typeof cursor === 'string' && cursor !== '';
  };
  return [
    ...(isIncomplete(baseline) ? ['baseline' as const] : []),
    ...(isIncomplete(candidate) ? ['candidate' as const] : []),
  ];
}

// MCP 2026-07-28 requires these beside `tools`. Not every tool keeps them when it saves a list,
// so they may only add a hint, never decide a verdict.
const isSavedOverNewMcp = (page: JsonObject | undefined) =>
  page !== undefined && ['resultType', 'ttlMs', 'cacheScope'].some((key) => Object.hasOwn(page, key));

const isRejected = (schema: JsonValue | undefined) => isRecord(schema) && schema.type !== 'object';

/**
 * A schema must say `type: "object"` itself. The official SDKs refuse the whole tool list when
 * one tool does not, also when the type is behind a `$ref`. So this needs the documents as
 * written, before references are expanded. MCP 2026-07-28 dropped the rule for outputs only.
 */
export function findRejectedSchemas(
  baseline: JsonValue,
  candidate: JsonValue,
  mcpVersion: McpVersion = '2025-11-25',
): DiffChange[] {
  const before = findToolList(baseline);
  const after = findToolList(candidate);
  if (!before || !after) return [];
  const oldTools = new Map(before.tools.filter(isRecord).map((tool) => [tool.name, tool]));
  const found = new Map<string, DiffChange>();
  // Official servers rewrite such an output for older apps, which this file then does not show.
  const hint = isSavedOverNewMcp(after.page) ? ' in a list saved over MCP 2026-07-28' : '';
  const rules = [
    { key: 'inputSchema', title: 'Input schema without type "object"' },
    ...(mcpVersion === '2025-11-25'
      ? [{ key: 'outputSchema', title: `Output schema without type "object"${hint}` }]
      : []),
  ];
  for (const { key, title } of rules) {
    for (const tool of after.tools) {
      if (!isRecord(tool) || typeof tool.name !== 'string') continue;
      const schema = tool[key];
      const oldSchema = oldTools.get(tool.name)?.[key];
      if (!isRecord(schema) || !isRejected(schema) || isRejected(oldSchema)) continue;
      const path = `${after.path}.${tool.name}.${key}.type`;
      const oldType = isRecord(oldSchema) ? oldSchema.type : undefined;
      found.set(path, {
        id: `${path}:rejected`,
        category: 'breaking',
        path,
        title,
        ...(oldType === undefined ? {} : { before: oldType }),
        ...(schema.type === undefined ? {} : { after: schema.type }),
      });
    }
  }
  return [...found.values()];
}

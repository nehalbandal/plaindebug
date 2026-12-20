export interface NormalizedTool {
  name: string;
  descriptionText: string;
  schemaValue: unknown;
  rawTool: unknown;
}

export type PayloadFormat =
  | 'mcp_tools_list'
  | 'openai_tools'
  | 'anthropic_tools'
  | 'raw_json';

export function extractTools(parsed: unknown): {
  format: PayloadFormat;
  tools: NormalizedTool[];
} {
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;

    // MCP tools/list response: { result: { tools: [...] } } or { tools: [...] }
    const mcpTools =
      Array.isArray(obj.tools)
        ? obj.tools
        : obj.result &&
            typeof obj.result === 'object' &&
            Array.isArray((obj.result as Record<string, unknown>).tools)
          ? ((obj.result as Record<string, unknown>).tools as unknown[])
          : null;

    if (mcpTools) {
      return {
        format: 'mcp_tools_list',
        tools: mcpTools.map((tool, idx) => {
          const t = (tool ?? {}) as Record<string, unknown>;
          return {
            name: typeof t.name === 'string' ? t.name : `tool_${idx}`,
            descriptionText: typeof t.description === 'string' ? t.description : '',
            schemaValue: t.inputSchema ?? t.input_schema ?? {},
            rawTool: tool,
          };
        }),
      };
    }

    // OpenAI / Anthropic array wrapper: { tools: [...] }
    if (Array.isArray(parsed)) {
      return detectArrayFormat(parsed);
    }
  }

  if (Array.isArray(parsed)) {
    return detectArrayFormat(parsed);
  }

  return {
    format: 'raw_json',
    tools: [
      {
        name: 'payload_root',
        descriptionText: '',
        schemaValue: parsed,
        rawTool: parsed,
      },
    ],
  };
}

function detectArrayFormat(items: unknown[]): {
  format: PayloadFormat;
  tools: NormalizedTool[];
} {
  const first = (items[0] ?? {}) as Record<string, unknown>;

  // OpenAI function calling: { type: 'function', function: { name, description, parameters } }
  if (first.function && typeof first.function === 'object') {
    return {
      format: 'openai_tools',
      tools: items.map((item, idx) => {
        const fn = ((item as Record<string, unknown>)?.function ?? {}) as Record<
          string,
          unknown
        >;
        return {
          name: typeof fn.name === 'string' ? fn.name : `fn_${idx}`,
          descriptionText: typeof fn.description === 'string' ? fn.description : '',
          schemaValue: fn.parameters ?? {},
          rawTool: item,
        };
      }),
    };
  }

  // Anthropic tools: { name, description, input_schema }
  return {
    format: 'anthropic_tools',
    tools: items.map((item, idx) => {
      const t = (item ?? {}) as Record<string, unknown>;
      return {
        name: typeof t.name === 'string' ? t.name : `tool_${idx}`,
        descriptionText: typeof t.description === 'string' ? t.description : '',
        schemaValue: t.input_schema ?? t.inputSchema ?? {},
        rawTool: item,
      };
    }),
  };
}

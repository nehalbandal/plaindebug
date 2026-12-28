export const SAMPLE_MCP_TOOLS_LIST = JSON.stringify(
  {
    jsonrpc: '2.0',
    id: 1,
    result: {
      tools: [
        {
          name: 'search_docs',
          description:
            'Searches internal engineering documentation, RFCs, and runbooks using semantic and keyword matching. Always prefer this before querying live tickets.',
          inputSchema: {
            type: 'object',
            properties: {
              query: { type: 'string', description: 'Search query string' },
              limit: { type: 'integer', default: 10 },
              filters: {
                type: 'object',
                properties: {
                  repo: { type: 'string' },
                  includeArchived: { type: 'boolean', default: false },
                },
              },
            },
            required: ['query'],
          },
        },
        {
          name: 'run_readonly_sql',
          description:
            'Executes a read-only SQL query against the analytics warehouse. Never use for DDL or mutations.',
          inputSchema: {
            type: 'object',
            properties: {
              sql: { type: 'string' },
              maxRows: { type: 'integer', default: 100 },
            },
            required: ['sql'],
          },
        },
      ],
    },
  },
  null,
  2
);

const SAMPLE_RUNTIME_LOGS = Array.from({ length: 24 }, (_, index) => {
  const sequence = index + 1;
  return {
    timestamp: `2026-12-19T14:${String(sequence).padStart(2, '0')}:00.000Z`,
    level: sequence % 6 === 0 ? 'warn' : 'info',
    service: ['api-gateway', 'billing-worker', 'search-index'][index % 3],
    requestId: `req_${String(sequence).padStart(4, '0')}`,
    status: sequence % 6 === 0 ? 429 : 200,
    durationMs: 18 + ((sequence * 17) % 240),
    message:
      sequence % 6 === 0
        ? 'Rate limit reached while processing downstream request.'
        : 'Request completed successfully.',
  };
});

export const SAMPLE_MCP_TOOL_CALL_RESULT = JSON.stringify(
  {
    jsonrpc: '2.0',
    id: 2,
    result: {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              query: 'recent service logs',
              rows: SAMPLE_RUNTIME_LOGS,
            },
            null,
            2
          ),
        },
        {
          type: 'text',
          text: 'Returned all matching rows. Use limit and cursor for smaller pages.',
        },
      ],
      metadata: {
        total: 1248,
        limit: null,
        nextCursor: null,
        generatedAt: '2026-12-19T14:30:00.000Z',
      },
      isError: false,
    },
  },
  null,
  2
);

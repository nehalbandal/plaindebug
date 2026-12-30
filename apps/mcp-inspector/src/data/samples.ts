// Every key, person and address below is made up.

const failedRefund = {
  jsonrpc: '2.0',
  id: 7,
  result: {
    isError: true,
    content: [
      {
        type: 'text',
        text: `Refund failed for order 48213: Stripe returned 401 for key ${'sk_test_' + 'EXAMPLE0notARealKey42'}. Could not save the failure to postgres://support_app:example-pw@db.internal:5432/orders`,
      },
    ],
    structuredContent: {
      customer: {
        plan: 'pro',
        email: 'maya.lindqvist@example.com',
        phone: '+1 415 555 0142',
        lastLoginIp: '203.0.113.24',
      },
      request: {
        method: 'POST',
        path: '/v1/refunds',
        headers: {
          authorization: 'Bearer example.support-agent.token',
          cookie: 'session=example-session-id; theme=dark',
        },
      },
      attempts: Array.from({ length: 18 }, (_, index) => ({
        attempt: index + 1,
        at: `2026-12-19T14:${String(index + 2).padStart(2, '0')}:00Z`,
        status: 401,
        durationMs: 180 + ((index * 37) % 90),
        retryable: false,
      })),
    },
  },
};

const orders = JSON.stringify(
  {
    customer: 'cus_1042',
    orders: [
      { id: 48213, status: 'delivered', total: 129.5 },
      { id: 48377, status: 'refund_pending', total: 42 },
      { id: 48401, status: 'shipped', total: 18.25 },
    ],
  },
  null,
  2,
);

const cutOffResult = {
  jsonrpc: '2.0',
  id: 8,
  result: {
    isError: false,
    // Ends inside the last order, as when a tool limits the length of its output.
    content: [{ type: 'text', text: orders.slice(0, orders.indexOf('"shipped"')) }],
  },
};

const helpdeskTools = {
  jsonrpc: '2.0',
  id: 1,
  result: {
    tools: [
      {
        name: 'search_tickets',
        description: 'Search the helpdesk and return matching records.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Words to look for.' },
            limit: { type: 'integer', default: 10 },
          },
          required: ['query'],
        },
      },
      {
        name: 'search_customers',
        description: 'Search the helpdesk and return matching records.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Words to look for.' },
            limit: { type: 'integer', default: 10 },
          },
          required: ['query'],
        },
      },
      {
        name: 'create_ticket',
        description:
          'Create a helpdesk ticket for a customer. Search for an existing ticket first, because duplicates have to be merged by hand. Use this for problems that need a reply from a person, and not for feedback or feature requests.',
        inputSchema: {
          type: 'object',
          properties: {
            ticket: {
              type: 'object',
              description: 'The ticket to create.',
              properties: {
                subject: { type: 'string', description: 'One line that names the problem, without the customer name.' },
                body: { type: 'string', description: 'What happened, what the customer expected, and what was tried already.' },
                priority: {
                  type: 'string',
                  enum: ['low', 'normal', 'high', 'urgent'],
                  description: 'Use urgent only when the customer cannot work at all.',
                },
                requester: {
                  type: 'object',
                  description: 'The customer who reported the problem.',
                  properties: {
                    customerId: { type: 'string', description: 'The ID returned by search_customers.' },
                    contact: {
                      type: 'object',
                      properties: {
                        channel: { type: 'string', enum: ['email', 'phone', 'chat'] },
                        address: { type: 'string', description: 'Email address, phone number or chat handle.' },
                      },
                    },
                  },
                  required: ['customerId'],
                },
              },
              required: ['subject', 'body', 'requester'],
            },
          },
          required: ['ticket'],
        },
      },
    ],
  },
};

export interface Sample {
  label: string;
  /** What went wrong, and where on the page to look. */
  note: string;
  json: string;
}

const toJson = (value: unknown) => JSON.stringify(value, null, 2);

export const SAMPLES: [Sample, ...Sample[]] = [
  {
    label: 'Share a failed call',
    note: 'A refund tool failed, and its response holds a payment key, a database password and customer details. Choose “Preview redacted” under the editor to see a copy that hides them but keeps the error.',
    json: toJson(failedRefund),
  },
  {
    label: 'Find broken JSON',
    note: 'The agent says an order is missing, though the call succeeded. The tool cut its own output short, so the JSON inside “text” is broken. The warning under the editor shows where.',
    json: toJson(cutOffResult),
  },
  {
    label: 'Review tool definitions',
    note: 'The agent keeps searching customers when it should search tickets. The findings show that both tools have the same description, and that a third tool is large and deeply nested.',
    json: toJson(helpdeskTools),
  },
];

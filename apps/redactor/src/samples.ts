// Every key, person and address below is made up.

const call = (id: string, input: object) => ({ type: 'tool_use', id, name: 'run_query', input });
const sessionLog = [
  { type: 'user', user: 'sam.okafor@example.com', text: 'Why can maya.lindqvist@example.com not log in?' },
  { type: 'assistant', content: [call('call_1', { sql: "select * from users where email = 'maya.lindqvist@example.com'" })] },
  { type: 'tool_result', id: 'call_1', text: 'DB_PASSWORD=example-pw\nerror: connection refused from 203.0.113.24' },
  { type: 'assistant', content: [call('call_2', { url: 'postgres://support_app:example-pw@db.internal:5432/users' })] },
  { type: 'tool_result', id: 'call_2', rows: [{ email: 'maya.lindqvist@example.com', locked: true, attempts: 5 }] },
  { type: 'assistant', text: 'The account of maya.lindqvist@example.com is locked after 5 failed attempts.' },
].map((line) => JSON.stringify(line)).join('\n');

const serverLog = `2026-12-30 09:14:02 INFO  Starting from /home/maya/support-bot
2026-12-30 09:14:02 INFO  DATABASE_URL=postgres://support_app:example-pw@db.internal:5432/users
2026-12-30 09:14:05 INFO  POST /login user=sam.okafor@example.com ip=203.0.113.24 status=200
2026-12-30 09:14:09 WARN  POST /refunds user=sam.okafor@example.com status=401
2026-12-30 09:14:09 ERROR Payment service refused key ${'sk_test_' + 'EXAMPLE0notARealKey42'}
2026-12-30 09:14:09 ERROR   at refund (/home/maya/support-bot/src/refund.js:41:11)`;

const list = (values: Record<string, string>) => Object.entries(values).map(([name, value]) => ({ name, value }));
const loginCode = { code: 'EXAMPLE-login-code-7f3a', state: 'EXAMPLE-state-91bd' };
const mcpError = {
  jsonrpc: '2.0',
  id: 7,
  error: { code: -32001, message: 'maya.lindqvist@example.com may read tickets, but the scope tickets:write is missing.' },
};
const networkRecording = JSON.stringify({
  log: {
    version: '1.2',
    creator: { name: 'Example browser', version: '1.0' },
    entries: [
      {
        request: {
          method: 'GET',
          url: `https://app.example.com/callback?${new URLSearchParams(loginCode)}`,
          queryString: list(loginCode),
        },
        response: { status: 302, headers: list({ 'Set-Cookie': 'sid=EXAMPLE-session-cookie; HttpOnly' }) },
      },
      {
        request: {
          method: 'POST',
          url: 'https://auth.example.com/token',
          postData: {
            mimeType: 'application/x-www-form-urlencoded',
            text: new URLSearchParams({ ...loginCode, login_hint: 'maya.lindqvist@example.com' }).toString(),
          },
        },
        response: { status: 200, content: { mimeType: 'application/json', text: '{"access_token":"EXAMPLE-access-token","scope":"tickets:read"}' } },
      },
      {
        request: {
          method: 'POST',
          url: 'https://mcp.example.com/mcp',
          headers: list({ Authorization: 'Bearer EXAMPLE-access-token', 'Mcp-Session-Id': 'EXAMPLE-mcp-session' }),
          postData: { mimeType: 'application/json', text: '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"close_ticket"}}' },
        },
        // Browsers save some answers as base64, which hides what is in them.
        response: { status: 403, content: { mimeType: 'application/json', encoding: 'base64', text: btoa(JSON.stringify(mcpError)) } },
      },
    ],
  },
}, null, 2);

export const SAMPLES = [
  {
    label: 'AI session file',
    note: 'A session saved as JSON Lines, with one record per line. The same person keeps the same label on every line, so a reader can still follow whose account was locked.',
    text: sessionLog,
  },
  {
    label: 'Server log',
    note: 'A refund failed. The log still shows which request failed and where, but no longer the password, the payment key or who it was.',
    text: serverLog,
  },
  {
    label: 'HAR file',
    note: 'A browser recording of a login, followed by a tool call that failed. The login code, token and session are gone. The last answer was saved as base64, so you could not read the email in it. Now you can see why the call failed: a scope is missing.',
    text: networkRecording,
  },
];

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
];

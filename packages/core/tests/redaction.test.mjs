import assert from 'node:assert/strict';
import test from 'node:test';
import { redactJson, redactText } from '../src/index.ts';

test('redacts credential patterns and common PII while returning category hits', () => {
  const input = {
    message: 'Bearer abc.def sk-1234567890abcdef ghp_abcdefghijklmnopqrstuvwxyz123456',
    contact: 'dev@example.com at 192.168.1.4',
    id: '550e8400-e29b-41d4-a716-446655440000',
  };
  const original = structuredClone(input);
  const result = redactJson(input);

  assert.equal(result.value.message, '[REDACTED] [REDACTED] [REDACTED]');
  assert.equal(result.value.contact, '[REDACTED] at [REDACTED]');
  assert.equal(result.value.id, '[REDACTED]');
  assert.equal(result.count, 6);
  assert.deepEqual(result.hits, [
    { category: 'Bearer token', count: 1 },
    { category: 'API key', count: 2 },
    { category: 'Email', count: 1 },
    { category: 'IPv4 address', count: 1 },
    { category: 'UUID', count: 1 },
  ]);
  assert.deepEqual(input, original);
});

test('redacts sensitive field values and detects patterns inside them', () => {
  const result = redactJson({
    api_key: 'sk-1234567890abcdef',
    authorization: 'Bearer sk-demo-123456',
    password: 'passphrase',
  });

  assert.deepEqual(result.value, {
    api_key: '[REDACTED]',
    authorization: '[REDACTED]',
    password: '[REDACTED]',
  });
  assert.deepEqual(result.hits, [
    { category: 'Sensitive field', count: 1 },
    { category: 'Bearer token', count: 1 },
    { category: 'API key', count: 2 },
  ]);
});

test('supports opting out of PII patterns and redacting plain text', () => {
  const result = redactText('dev@example.com Bearer abc.def', { includePii: false });

  assert.equal(result.value, 'dev@example.com [REDACTED]');
  assert.deepEqual(result.hits, [{ category: 'Bearer token', count: 1 }]);
});

test('keeps token counts and tokenizer names but still masks token credentials', () => {
  const usage = {
    max_tokens: 1024,
    maxOutputTokens: null,
    token_count: 12,
    tokenizer: 'cl100k_base',
    completion_tokens_details: { reasoning_tokens: 3 },
    inputSchema: { properties: { max_tokens: { type: 'integer', minimum: 1 } } },
  };
  assert.deepEqual(redactJson(usage).value, usage);
  assert.equal(redactJson(usage).count, 0);

  const secrets = {
    token: 123456,
    access_token: 'abc',
    refresh_tokens: ['abc'],
    session_tokens: { alice: 'abc' },
    tokenizer_api_token: 'abc',
    client_secret: 42,
    password: { type: 'integer' },
  };
  const result = redactJson(secrets);
  assert.deepEqual(Object.values(result.value), Array(7).fill('[REDACTED]'));
  assert.equal(result.count, 7);
});

test('redacts formatted phone numbers and US social security numbers', () => {
  for (const phone of ['(415) 555-0132', '415-555-0132', '415.555.0132', '415 555-0132', '(415) 555 0132', '1-415-555-0132', '+1 415 555 0132', '+91 98765 43210', '+442079460958']) {
    const result = redactText(`call ${phone}.`);
    assert.equal(result.value, 'call [REDACTED].', phone);
    assert.deepEqual(result.hits, [{ category: 'Phone number', count: 1 }], phone);
  }
  assert.deepEqual(redactText('ssn 123-45-6789').hits, [{ category: 'US SSN', count: 1 }]);
  assert.equal(redactText('415-555-0132 123-45-6789', { includePii: false }).count, 0);
});

test('leaves numbers that are not phone numbers or social security numbers', () => {
  const text = '2026-12-28T10:13:57.0660879Z 1735380837 4155550132 000-12-3456 900-12-3456 v1.2.3 +05:30 +1500 100 200 3000-4000';
  assert.equal(redactText(text).value, text);
});

const fake = 'fakefake0123456789abcdef01234567';

test('keeps Git addresses and version numbers, but still masks emails and IP addresses', () => {
  const kept = [
    'git clone git@github.com:acme/app.git',
    'origin ssh://git@gitlab.example.com/acme/app.git',
    'version 1.2.3.4 file_version=10.0.19041.1 Version: 1.2.3.4 v1.2.3.4',
    '{"version": "1.2.3.4", "appVersion":"2.0.0.1"}',
    'Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
  ];
  for (const text of kept) {
    assert.equal(redactText(text).value, text);
    const embedded = JSON.stringify({ log: `a\n${text}` });
    assert.equal(redactText(embedded).value, embedded);
  }
  const fields = { version: '1.2.3.4', app: { fileVersion: '1.2.3.4' }, env: [{ name: 'APP_VERSION', value: '1.2.3.4' }] };
  assert.deepEqual(redactJson(fields).value, fields);

  const masked = [
    ['digit@example.com', '[REDACTED]'],
    ['git.user@example.com', '[REDACTED]'],
    ['ssh root@10.0.0.1', 'ssh root@[REDACTED]'],
    ['db/10.0.0.1:5432', 'db/[REDACTED]:5432'],
    ['version 1.2.3.4 on 10.0.0.1', 'version 1.2.3.4 on [REDACTED]'],
    ['version check from 10.0.0.1', 'version check from [REDACTED]'],
  ];
  for (const [text, expected] of masked) assert.equal(redactText(text).value, expected);
  assert.deepEqual(redactJson({ ip: '1.2.3.4', version: 'seen at 10.0.0.1' }).value, { ip: '[REDACTED]', version: 'seen at [REDACTED]' });
});

test('redacts secrets in KEY=value text and keeps the rest', () => {
  const cases = [
    [`PATH=/usr/bin\nDATADOG_API_KEY=${fake}\nHOME=/root`, 'PATH=/usr/bin\nDATADOG_API_KEY=[REDACTED]\nHOME=/root'],
    ['DB_PASS=hunter2', 'DB_PASS=[REDACTED]'],
    ['DB_PASS=12345', 'DB_PASS=[REDACTED]'],
    ['export GPG_PASSPHRASE=correct horse battery\r\nA=1', 'export GPG_PASSPHRASE=[REDACTED]\r\nA=1'],
    ['REDIS_PASS="two words" next', 'REDIS_PASS="[REDACTED]" next'],
    ['DB_PASS="unclosed value', 'DB_PASS=[REDACTED]'],
    ['CLIENT_SECRET=sk-abcdefgh12!rest', 'CLIENT_SECRET=[REDACTED]'],
    ['docker run -e DB_PASS=a;b,c&d app', 'docker run -e DB_PASS=[REDACTED] app'],
    ['  DB_PASS: hunter2', '  DB_PASS: [REDACTED]'],
    ['failed with password=hunter2 for bob', 'failed with password=[REDACTED] for bob'],
  ];
  for (const [input, expected] of cases) {
    const result = redactText(input, { includePii: false });
    assert.equal(result.value, expected);
    assert.equal(result.count, 1, input);
    assert.equal(redactText(result.value).value, expected, 'redacting twice changes nothing');
    assert.equal(redactText(result.value).count, 0);
  }
});

test('redacts secrets in JSON that is embedded in text', () => {
  assert.equal(
    redactText('{"api_key": "abc\\"def", "password":123,"max_tokens": 5}').value,
    '{"api_key": "[REDACTED]", "password":[REDACTED],"max_tokens": 5}',
  );
  assert.equal(
    redactText(String.raw`{\"db_pass\":\"abc\",\"out\":\"A=1\nDB_PASS=x\nB=2\"}`).value,
    String.raw`{\"db_pass\":\"[REDACTED]\",\"out\":\"A=1\nDB_PASS=[REDACTED]\nB=2\"}`,
  );
});

test('redacts values that follow an escaped line break or tab', () => {
  const values = [
    'Bearer abc.def',
    'sk-1234567890abcdef',
    'ghp_abcdefghijklmnopqrstuvwxyz123456',
    'AKIAABCDEFGHIJKLMNOP',
    'Cookie: sid=abc123',
    'dev@example.com',
    '192.168.1.4',
    '550e8400-e29b-41d4-a716-446655440000',
    '123-45-6789',
    '+14155550123',
    '415-555-0123',
  ];
  for (const value of values) {
    const masked = value.startsWith('Cookie') ? 'Cookie: [REDACTED]' : '[REDACTED]';
    for (const lineBreak of ['\n', '\r\n', '\t']) {
      const expected = { content: `key:${lineBreak}${masked}` };
      const embedded = JSON.stringify({ content: `key:${lineBreak}${value}` });

      const result = redactJson({ text: embedded });
      assert.deepEqual(JSON.parse(result.value.text), expected, embedded);
      assert.equal(result.count, 1);

      // JSON inside JSON inside a string escapes the backslash again.
      const nested = redactText(JSON.stringify({ text: embedded }));
      assert.deepEqual(JSON.parse(JSON.parse(nested.value).text), expected, embedded);
    }
  }
  assert.equal(redactText('CORP\\bob@example.com').value, 'CORP\\[REDACTED]');
  assert.equal(redactText('task-1234567890 x123-45-6789').count, 0);
});

test('leaves ordinary text that only mentions secrets', () => {
  const text = [
    'max_tokens=100 tokenizer=cl100k PWD=/root OLDPWD=/tmp MONKEY=banana BYPASS=1',
    'Error: invalid token: expected a string',
    'password: must be 8 characters',
    'if (token==null) token = next()',
    'Cookie: a small biscuit',
    'http://localhost:5173/a@b https://x.test/?key=name&page=2',
    '{"token": null, "password": {"type": "string"}}',
  ].join('\n');
  assert.equal(redactText(text).value, text);
});

test('redacts passwords and credentials in URLs', () => {
  const cases = [
    ['postgres://app:p@ss:w0rd@db:5432/orders', 'postgres://app:[REDACTED]@db:5432/orders'],
    ['redis://:hunter2@cache:6379', 'redis://:[REDACTED]@cache:6379'],
    [`https://x.test/run?api_key=${fake}&page=2#top`, 'https://x.test/run?api_key=[REDACTED]&page=2#top'],
    [`https://x.test/f?a=1&X-Amz-Signature=${fake}`, 'https://x.test/f?a=1&X-Amz-Signature=[REDACTED]'],
    [`https://x.test/f?key=${fake}`, 'https://x.test/f?key=[REDACTED]'],
  ];
  for (const [input, expected] of cases) {
    const result = redactText(input, { includePii: false });
    assert.equal(result.value, expected);
    assert.deepEqual(result.hits, [{ category: 'URL credential', count: 1 }]);
  }
  assert.equal(
    redactText('DATABASE_URL=postgres://app:hunter2@db/orders').value,
    'DATABASE_URL=postgres://app:[REDACTED]@db/orders',
  );
});

test('redacts cookies in headers, maps and browser tool calls', () => {
  assert.equal(
    redactText(`curl -H 'cookie: auth=${fake}; ct0="abc"' x.test`).value,
    "curl -H 'cookie: [REDACTED]' x.test",
  );
  assert.equal(
    redactText('Set-Cookie: sid=abc; Path=/; Expires=Wed, 21 Oct 2026 07:28:00 GMT\nVary: *').value,
    'Set-Cookie: [REDACTED]\nVary: *',
  );
  const result = redactJson({
    headers: { Cookie: 'sid=abc', 'set-cookie': ['a=b', 'c=d'] },
    cookies: [{ name: 'ct0', value: 'abc', domain: '.x.test', secure: true }],
    session: { cookies: { sid: 'abc' } },
  });
  assert.deepEqual(result.value, {
    headers: { Cookie: '[REDACTED]', 'set-cookie': ['[REDACTED]', '[REDACTED]'] },
    cookies: [{ name: 'ct0', value: '[REDACTED]', domain: '.x.test', secure: true }],
    session: { cookies: { sid: '[REDACTED]' } },
  });
  assert.deepEqual(result.hits, [{ category: 'Cookie', count: 5 }]);
});

test('redacts more credential fields, name/value pairs and private keys', () => {
  const secrets = {
    DB_PASS: 'x',
    dbPass: 'x',
    MYSQL_PWD: 'x',
    GPG_PASSPHRASE: 'x',
    private_key: 'x',
    aws_access_key_id: 'x',
    encryptionKey: 'x',
  };
  const result = redactJson(secrets);
  assert.deepEqual(Object.values(result.value), Array(7).fill('[REDACTED]'));
  assert.equal(result.count, 7);

  assert.deepEqual(redactJson({ env: [{ name: 'DB_PASS', value: 'x' }, { name: 'PORT', value: '80' }] }).value, {
    env: [{ name: 'DB_PASS', value: '[REDACTED]' }, { name: 'PORT', value: '80' }],
  });

  const pem = redactText('PRIVATE_KEY=-----BEGIN RSA PRIVATE KEY-----\nabc\ndef\n-----END RSA PRIVATE KEY-----\nA=1');
  assert.equal(pem.value, 'PRIVATE_KEY=[REDACTED]\nA=1');
  assert.equal(pem.count, 1);
  assert.equal(redactText('-----BEGIN PRIVATE KEY-----\ncut off').value, '[REDACTED]');
});

test('redacts encrypted reasoning, which can be turned back into text', () => {
  const blob = fake + fake;
  const result = redactJson([
    { type: 'thinking', thinking: '', signature: blob },
    { type: 'redacted_thinking', data: blob },
    { type: 'reasoning', encrypted_content: blob },
    { thoughtSignature: blob },
  ]);
  assert.ok(!JSON.stringify(result.value).includes(fake));
  assert.equal(result.count, 4);
});

test('keeps schemas and look-alike fields readable', () => {
  const value = {
    inputSchema: {
      properties: {
        cookies: { type: 'array', items: { type: 'string' } },
        cookie: { type: 'string' },
        signature: { type: 'string', description: 'Function signature' },
        private_key: { type: 'string' },
        encrypted_content: { type: 'string' },
      },
    },
    signature: 'search(query: string): Result[]',
    accept_cookies: true,
    has_private_key: true,
    tests_pass: 12,
    bypass: 'yes',
    pass: 'yes',
    PWD: '/root',
    primaryKey: 'id',
  };
  assert.deepEqual(redactJson(value).value, value);
  assert.equal(redactJson(value).count, 0);
});

// Made-up keys, joined from parts so that secret scanners do not flag this file.
const letters = (length) => 'aB3dE5gH7jK9mN1pQ2rS4tU6vW8xY0zC'.repeat(5).slice(0, length);
const vendorKeys = {
  'GitHub fine-grained': 'github' + '_pat_' + letters(22) + '_' + letters(59),
  'GitHub App': 'ghs' + '_12345_eyJ' + letters(30) + '.eyJ' + letters(60) + '.' + letters(43),
  'Slack bot': 'xoxb' + '-123456789012-123456789012-' + letters(24),
  'Slack app': 'xapp' + '-1-A0123456789-1234567890123-' + letters(64),
  Google: 'AIza' + letters(33) + '_-',
  Stripe: 'sk' + '_live_' + letters(24),
  'Stripe restricted': 'rk' + '_test_' + letters(24),
  npm: 'npm' + '_' + letters(36),
  'Hugging Face': 'hf' + '_' + letters(34),
  GitLab: 'glpat' + '-' + letters(19) + '-',
  'GitLab routable': 'glpat' + '-' + letters(27) + '.01.' + 'a1b2c3d4e',
  Groq: 'gsk' + '_' + letters(52),
  Pinecone: 'pcsk' + '_' + letters(5) + '_' + letters(63),
  Perplexity: 'pplx' + '-' + letters(48),
  'Cloudflare user': 'cfut' + '_' + letters(48),
  'Cloudflare account': 'cfat' + '_' + letters(48),
  Telegram: '123456789' + ':AA' + letters(33),
  'AWS temporary': 'ASIA' + 'ABCDEFGHIJKLMNOP',
  JWT: 'eyJ' + letters(20) + '.eyJ' + letters(30) + '.' + letters(42) + '-',
};

test('redacts vendor keys that have no name next to them', () => {
  for (const [vendor, key] of Object.entries(vendorKeys)) {
    const category = vendor === 'JWT' ? 'Bearer token' : 'API key';
    const sentence = redactText('request with ' + key + ', then retried', { includePii: false });
    assert.equal(sentence.value, 'request with [REDACTED], then retried', vendor);
    assert.deepEqual(sentence.hits, [{ category, count: 1 }], vendor);

    // After an escaped line break, where the key follows the letter "n".
    const embedded = redactJson({ text: JSON.stringify({ log: 'failed:\n' + key + '\nend' }) });
    assert.deepEqual(JSON.parse(embedded.value.text), { log: 'failed:\n[REDACTED]\nend' }, vendor);
  }
});

test('redacts keys inside Telegram and Slack addresses', () => {
  assert.equal(
    redactText('GET https://api.telegram.org/bot' + vendorKeys.Telegram + '/sendMessage 401').value,
    'GET https://api.telegram.org/bot[REDACTED]/sendMessage 401',
  );
  assert.equal(
    redactText('POST https://hooks.slack.com/services/T01234567/B01234567/' + letters(24) + ' 404').value,
    'POST https://hooks.slack.com/services/[REDACTED] 404',
  );
});

test('counts a JWT in a bearer header once', () => {
  const header = 'Bearer ' + vendorKeys.JWT;
  assert.deepEqual(redactText(header).hits, [{ category: 'Bearer token', count: 1 }]);
  assert.deepEqual(redactJson({ authorization: header }).hits, [{ category: 'Bearer token', count: 1 }]);
});

test('leaves names that only look like vendor keys', () => {
  const text = [
    'npm_config_registry npm_lifecycle_event npm_package_devDependencies_typescript',
    'hf_hub_download hf_transformers_model_cache_directory_path gsk_learn sk_test_split',
    'glow-in-the-dark-stickers-for-kids github_pat_ xoxb- AIzawa',
    'cfat_results.csv pplx-api pcsk_index eyJhbGciOiJIUzI1NiJ9 12:34:56 1735380837:done',
    'https://hooks.slack.com/services/ https://api.telegram.org/bot',
  ].join('\n');
  assert.equal(redactText(text).value, text);
});

test('stays fast on long text', () => {
  for (const unit of ['a.', 'a-', '\\', 'token="\\', 'x://a:', 'cookie: a=b;', '-----BEGIN PRIVATE KEY', '?a', 'a=b;', '"token":"', 'eyJ-', 'eyJaaaaaaaaaaaa.', '1:', '12345', 'ghs_', 'glpat-', 'hooks.slack.com/services/']) {
    const start = performance.now();
    redactText(unit.repeat(50_000), { includePii: false });
    assert.ok(performance.now() - start < 2000, JSON.stringify(unit));
  }
});

test('stays fast on long runs of spaces, dashes and names', () => {
  for (const text of [' ', '\t', '\n', '\r\n', 'a-', '1.', '--', 'cookie:', 'a '].map((unit) => unit.repeat(50_000)).concat(`password is${' '.repeat(50_000)}`)) {
    const start = performance.now();
    redactText(text);
    assert.ok(performance.now() - start < 2000, JSON.stringify(text.slice(0, 14)));
  }
});

test('finds emails and file owners next to other punctuation', () => {
  const cases = {
    '--maya.lee-x@example.com': '--[REDACTED]',
    'a-b-c.d+e@example.com, x': '[REDACTED], x',
    '\\nmaya-lee@example.com': '\\n[REDACTED]',
    'a@example.com%b@example.com': '[REDACTED][REDACTED]',
    'ssh -git@github.com': 'ssh -git@github.com',
    '-rw-r--r-- 1    maya     maya   20 a.txt': '-rw-r--r-- 1    [REDACTED]     [REDACTED]   20 a.txt',
    'password is   : test@1234': 'password is   : [REDACTED]',
  };
  for (const [text, expected] of Object.entries(cases)) assert.equal(redactText(text).value, expected);
});

test('judges a path used as a name by its last part', () => {
  const kept = { 'C:\\repos\\token-app\\notes.md': { version: 1 }, '/home/secret-santa/list.txt': 'x' };
  assert.deepEqual(redactJson(kept).value, kept);
  assert.deepEqual(redactJson({ '/prod/db/password': 'x', 'token/id': 'y' }).value, { '/prod/db/password': '[REDACTED]', 'token/id': '[REDACTED]' });
});

test('hides the user name in folder paths and file listings', () => {
  const hidden = [
    ['C:\\Users\\maya\\repo', 'C:\\Users\\[REDACTED]\\repo'],
    ['C:\\\\Users\\\\maya\\\\repo', 'C:\\\\Users\\\\[REDACTED]\\\\repo'],
    ['C:\\Users\\Maya Lind\\repo', 'C:\\Users\\[REDACTED]\\repo'],
    ['c:/Users/maya/x and /c/Users/maya', 'c:/Users/[REDACTED]/x and /c/Users/[REDACTED]'],
    ['/mnt/c/Users/maya/x', '/mnt/c/Users/[REDACTED]/x'],
    ['at /Users/maya.lind/app.js:3', 'at /Users/[REDACTED]/app.js:3'],
    ['cwd=/home/maya', 'cwd=/home/[REDACTED]'],
    ['see "/home/maya", then file:///home/maya.', 'see "/home/[REDACTED]", then file:///home/[REDACTED].'],
    ['~/.claude/projects/C--Users-maya-repo/a', '~/.claude/projects/C--Users-[REDACTED]-repo/a'],
    ['.claude\\projects\\-home-maya-repo', '.claude\\projects\\-home-[REDACTED]-repo'],
    ['-rw-r--r-- 1 maya 197609 20 Dec 29 a.md', '-rw-r--r-- 1 [REDACTED] 197609 20 Dec 29 a.md'],
    ['drwxr-xr-x@ 5 maya  maya 160 b', 'drwxr-xr-x@ 5 [REDACTED]  [REDACTED] 160 b'],
    ['-rwxr-xr-x 1 maya staff 160 c', '-rwxr-xr-x 1 [REDACTED] staff 160 c'],
  ];
  for (const [before, after] of hidden) assert.equal(redactText(before).value, after);
  assert.deepEqual(redactText('/home/maya').hits, [{ category: 'User name', count: 1 }]);
  assert.equal(redactText('/home/maya', { includePii: false }).value, '/home/maya');
});

test('leaves shared accounts, web addresses and stand-ins alone', () => {
  for (const text of [
    'C:\\Users\\Public\\x', 'C:\\Users\\Default', '/home/runner/work', '/Users/Shared/x', '/home/node/app', '/home/user/x',
    'https://example.com/home/about', 'GET /v2/Users/42', 'GET /users/42', '/api/home/list', 'src/home/index.ts',
    '/home/$USER/x', 'C:\\Users\\%USERNAME%\\x', '/home/<name>/x', '/Users/.../x', '/home/', 'nav-home-link',
    '-rw-r--r-- 1 root root 20 a', '-rw-r--r-- 1 1000 1000 20 a',
  ]) assert.equal(redactText(text).value, text);
});

test('hides a secret in a sentence or in YAML', () => {
  const cases = [
    ['Search query. user id is 123 and password is test@1234', 'Search query. user id is 123 and password is [REDACTED]'],
    ['The password for maya is hunter2.', 'The password for maya is [REDACTED].'],
    ['Password was Tr0ub4dor&3, please change it', 'Password was [REDACTED], please change it'],
    ['my pwd is: Tr@vel!', 'my pwd is: [REDACTED]'],
    ['password is now "sunshine"', 'password is now "[REDACTED]"'],
    ['passcode is 482913', 'passcode is [REDACTED]'],
    ['db_password: hunter2', 'db_password: [REDACTED]'],
    ['client_secret: a1b2c3d4e5', 'client_secret: [REDACTED]'],
    ['The API key is 9f8e7d6c5b', 'The API key is [REDACTED]'],
    ['first\\npassword is test@1234\\nnext', 'first\\npassword is [REDACTED]\\nnext'],
  ];
  for (const [text, expected] of cases) assert.equal(redactText(text).value, expected);
});

test('keeps ordinary sentences about passwords and tokens', () => {
  const kept = [
    'password is required', 'Password is incorrect.', 'password: must be 8 characters', 'password is case-sensitive',
    'password is 12 characters long', 'password is 1024 characters long', 'password is an 8-character code',
    'password is base64-encoded', 'token is sha256 hashed', 'password: $DB_PASSWORD', 'password: ${PASS1}',
    'password: <your-password1>', 'password: "string"', 'password: process.env.PASS1', 'token: getToken2()',
    'password: https://example.com/reset1', "PWD: '/srv/app2'", 'PWD: C:/work2', 'Unexpected token: }', 'token: 4096', 'total tokens: 12345',
    'The token is expired', 'password reset: step 2', 'password is [SECRET_1]', 'secret is out',
  ];
  for (const text of kept) assert.equal(redactText(text).value, text);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanText, redactText } from '../src/index.ts';

const base64 = (value) => Buffer.from(value).toString('base64');
const har = (...entries) => JSON.stringify({ log: { version: '1.2', entries } });
const clean = (entry, options) => {
  const result = cleanText(har(entry), options);
  assert.equal(result.format, 'har');
  return JSON.parse(result.text).log.entries[0];
};
const sent = (text) => clean({ request: { postData: { text } } }).request.postData.text;
const received = (text, extra) => clean({ response: { content: { text, ...extra } } }).response.content;

test('gives a login code the same label in the address, its parameters and a form', () => {
  const url = 'https://app.example.com/cb?code=4%2F0AbCdEf123&state=xYz12345&page=2';
  const { request, response } = clean({
    request: { url, queryString: [{ name: 'code', value: '4/0AbCdEf123' }, { name: 'page', value: '2' }], postData: { text: 'grant_type=authorization_code&code=4%2F0AbCdEf123&code_verifier=abcd-efgh' } },
    response: { redirectURL: url, headers: [{ name: 'Location', value: url }] },
  });
  const cleaned = 'https://app.example.com/cb?code=[SECRET_1]&state=[SECRET_2]&page=2';
  assert.equal(request.url, cleaned);
  assert.deepEqual(request.queryString.map(({ value }) => value), ['[SECRET_1]', '2']);
  assert.equal(request.postData.text, 'grant_type=authorization_code&code=[SECRET_1]&code_verifier=[SECRET_3]');
  assert.equal(response.redirectURL, cleaned);
  assert.equal(response.headers[0].value, cleaned);
});

test('hides session headers and keeps ordinary ones', () => {
  const headers = { 'Mcp-Session-Id': 'abc-123', 'X-CSRF-Token': 'abc-124', 'Ocp-Apim-Subscription-Key': 'abc-125', 'X-Request-Id': 'abc-126', 'Content-Type': 'text/html', 'Sec-WebSocket-Key': 'abc-127' };
  const { request } = clean({ request: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })) } });
  assert.deepEqual(request.headers.map(({ value }) => /^\[/.test(value)), [true, true, true, false, false, false]);
});

test('labels cookies as cookies', () => {
  const { response } = clean({ response: { cookies: [{ name: 'sid', value: 'abcd1234' }], headers: [{ name: 'Set-Cookie', value: 'sid=abcd1234; Path=/' }] } });
  assert.equal(response.cookies[0].value, '[COOKIE_1]');
  assert.match(response.headers[0].value, /^\[COOKIE_2\]/);
});

test('hides SAML logins and other hidden fields in pages and forms', () => {
  const saml = base64('<samlp:Response>maya</samlp:Response>');
  assert.equal(sent(`SAMLResponse=${encodeURIComponent(saml)}&RelayState=%2Fhome`), 'SAMLResponse=[SECRET_1]&RelayState=%2Fhome');
  assert.equal(received(`<input type="hidden" name="SAMLResponse" value="${saml}"/><input name="page" value="2">`).text,
    '<input type="hidden" name="SAMLResponse" value="[SECRET_1]"/><input name="page" value="2">');
  assert.equal(received('<meta name=csrf-token content=abcd1234><input type=password name=p value="abc def">').text,
    '<meta name=csrf-token content=[SECRET_1]><input type=password name=p value="[SECRET_2]">');
  assert.equal(received('<a/><saml:Assertion ID="1"><b>maya</b></saml:Assertion><c/>').text, '<a/>[SECRET_1]<c/>');
});

test('hides login values in JSON and in forms with files', () => {
  assert.equal(sent('{"code":"abc12345","otp":482913,"sessionId":"s-123456","page":"2"}'),
    '{"code":"[SECRET_1]","otp":"[SECRET_2]","sessionId":"[SECRET_3]","page":"2"}');
  assert.equal(sent('--x\r\nContent-Disposition: form-data; name="password"\r\n\r\nhunter two\r\n--x\r\nContent-Disposition: form-data; name="note"\r\n\r\nhello\r\n--x--'),
    '--x\r\nContent-Disposition: form-data; name="password"\r\n\r\n[SECRET_1]\r\n--x\r\nContent-Disposition: form-data; name="note"\r\n\r\nhello\r\n--x--');
});

test('keeps codes and states that help with the bug', () => {
  for (const text of ['{"code":"invalid_request","state":"open"}', '{"error":{"code":"E1001-TIMEOUT"}}', 'if(a){b;state=x1Y2z3a4b5}', '<a accesskey="z">']) {
    assert.equal(received(text).text, text);
  }
  const url = 'https://example.com/a?code=404&state=closed&q=50%25%20off&redirect=https%3A%2F%2Fexample.com%2Fb';
  assert.equal(clean({ request: { url } }).request.url, url);
});

test('hides what an address holds in encoded form', () => {
  const url = 'https://example.com/users/maya%40example.com?next=https%3A%2F%2Fa.example%2Fcb%3Fcode%3Dabc12345%26x%3D1';
  assert.equal(clean({ request: { url } }).request.url,
    'https://example.com/users/[EMAIL_1]?next=https%3A%2F%2Fa.example%2Fcb%3Fcode%3D[SECRET_1]%26x%3D1');
  assert.equal(clean({ request: { url: 'https://example.com/cart;jsessionid=1A2B?page=2' } }).request.url, 'https://example.com/cart;jsessionid=[SECRET_1]?page=2');
});

test('opens base64, and takes out what it cannot read', () => {
  assert.deepEqual(received(base64('{"password":"hunter2","city":"Malmö"}'), { encoding: 'base64' }), { text: '{"password":"[SECRET_1]","city":"Malmö"}' });
  for (const text of [base64(Uint8Array.from([137, 80, 78, 71, 0, 1])), base64(Uint8Array.from([8, 1, 18, 3])), 'not base64!']) {
    assert.deepEqual(received(text, { encoding: 'base64', size: 6 }), { text: '[CONTENT_1]', size: 6 });
  }
  const messages = clean({ _webSocketMessages: [{ opcode: 2, data: base64('token=abcd1234') }, { opcode: 1, data: 'maya@example.com' }] })._webSocketMessages;
  assert.deepEqual(messages.map(({ data }) => data), ['token=[SECRET_1]', '[EMAIL_1]']);
});

test('does not clean a HAR file twice, and can keep personal data', () => {
  const source = har({
    request: { url: 'https://example.com/cb?code=abc12345&u=maya%40example.com', headers: [{ name: 'X-Session-Id', value: 'abcd1234' }] },
    response: { content: { encoding: 'base64', text: base64(Uint8Array.from([0, 1])) } },
  });
  const once = cleanText(source).text;
  assert.equal(cleanText(once).text, once);
  assert.match(cleanText(source, { includePii: false }).text, /code=\[SECRET_1\]&u=maya%40example\.com/);
  assert.equal(cleanText('{"log":{"entries":1}}').format, 'json');
});

test('also finds login codes in the web addresses of a log', () => {
  assert.equal(redactText('GET /cb?code=abc12345&state=open&SAMLRequest=fZJNT').value, 'GET /cb?code=[REDACTED]&state=open&SAMLRequest=[REDACTED]');
});

test('stays fast on long HAR content', () => {
  for (const unit of ['<input ', '<input name=', '<input>', '<Assertion ', '"code":"', 'name="a"\r\n', '%40', 'a%40', '?a=', '%253D', ' ', '\\"', ';jsessionid=']) {
    const start = performance.now();
    received(unit.repeat(50_000));
    assert.ok(performance.now() - start < 3000, `${JSON.stringify(unit)} ${performance.now() - start}`);
  }
});

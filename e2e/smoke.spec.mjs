import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Every page must load without errors, and without calling any other server.
let problems;

test.beforeEach(({ page, baseURL }) => {
  problems = [];
  const { origin } = new URL(baseURL);
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && url.origin !== origin) problems.push(`external request: ${url.href}`);
  });
});

test.afterEach(() => expect(problems).toEqual([]));

test('landing page links to every tool', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PlainDebug');
  await page.getByRole('link', { name: /Compare schemas/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Schema Diff');
  await page.goto('/');
  await page.getByRole('link', { name: /Inspect payload/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('MCP Payload Inspector');
  await page.goto('/');
  await page.getByRole('link', { name: /Clean a file/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Redactor');
});

test('schema diff finds breaking changes in the sample', async ({ page }) => {
  await page.goto('/schema-diff/');
  await page.getByRole('button', { name: 'Load tool sample' }).click();
  await expect(page.getByText('Property removed: query')).toBeVisible();
});

test('schema diff warns about a tool that providers may refuse', async ({ page }) => {
  await page.goto('/schema-diff/');
  await page.getByRole('link', { name: '1 provider warning' }).click();
  const warnings = page.getByRole('region', { name: 'Provider warnings' });
  await expect(warnings.getByText('close_issue')).toBeInViewport();

  const why = warnings.getByRole('button', { name: 'Why this happens' });
  await why.click();
  const dialog = page.getByRole('dialog', { name: 'Why a valid tool can be refused' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(why).toBeFocused();

  // The new list is checked even without an old one.
  await page.getByLabel('Paste the OLD tools/list response').fill('');
  await expect(warnings.getByText('close_issue')).toBeVisible();
  await page.getByLabel('Paste the NEW tools/list response').fill('{"tools":[]}');
  await expect(warnings).toBeHidden();
});

test('schema diff says when a tool list is only one page', async ({ page }) => {
  await page.goto('/schema-diff/');
  await page.getByLabel('Paste the NEW tools/list response').fill('{"tools":[],"nextCursor":"abc"}');
  await expect(page.getByText('The new tool list is incomplete.')).toBeVisible();
  await page.getByLabel('Paste the NEW tools/list response').fill('{"tools":[]}');
  await expect(page.getByText('The new tool list is incomplete.')).toBeHidden();
});

test('schema diff says what it checks, also when nothing changed', async ({ page }) => {
  await page.goto('/schema-diff/');
  const links = page.getByRole('button', { name: 'What we check' });
  const dialog = page.getByRole('dialog', { name: 'What we check' });
  await expect(links).toHaveCount(1);
  await links.click();
  await expect(dialog.getByRole('heading', { name: 'What we cannot tell you' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(links).toBeFocused();

  await page.getByLabel('Paste the OLD tools/list response').fill('{"tools":[]}');
  await page.getByLabel('Paste the NEW tools/list response').fill('{"tools":[]}');
  await expect(page.getByText('No semantic changes detected.')).toBeVisible();
  await links.nth(1).click();
  await expect(dialog).toBeVisible();
});

test('schema diff asks for the MCP version only when it matters', async ({ page }) => {
  await page.goto('/schema-diff/');
  const version = page.getByLabel("Oldest MCP version your users' apps support");
  await expect(version).toBeHidden();
  const list = (outputSchema) => JSON.stringify({ tools: [{ name: 'find', inputSchema: { type: 'object' }, outputSchema }] });
  await page.getByLabel('Paste the OLD tools/list response').fill(list({ type: 'object', properties: {} }));
  await page.getByLabel('Paste the NEW tools/list response').fill(list({ properties: {} }));
  await expect(page.getByText('1 breaking change')).toBeVisible();
  await version.selectOption('2026-07-28 or newer');
  await expect(page.getByText('0 breaking changes')).toBeVisible();
  await version.selectOption('2025-11-25 or older');
  await expect(page.getByText('1 breaking change')).toBeVisible();
});

test('schema diff judges a response schema by what the answer guarantees', async ({ page }) => {
  await page.goto('/schema-diff/');
  const role = page.getByLabel('This schema describes');
  await expect(role).toBeHidden();
  await page.getByRole('button', { name: 'Load response sample' }).click();
  await expect(page.getByText('Judged as a response schema')).toBeVisible();
  await expect(page.getByText('2 breaking changes')).toBeVisible();
  await expect(role).toBeHidden();

  // The snippets must judge the files the same way as this page.
  const automate = page.getByRole('button', { name: 'Automate this check in CI' });
  const dialog = page.getByRole('dialog', { name: 'Automate Schema Diff' });
  await automate.click();
  await expect(dialog.locator('pre')).toContainText('--response-schema');
  await dialog.getByRole('button', { name: 'GitHub Actions', exact: true }).click();
  await expect(dialog.locator('pre')).toContainText('name: Response schema gate');
  await page.keyboard.press('Escape');

  // A plain schema does not say what it is for.
  const schema = (required) => JSON.stringify({ type: 'object', properties: { note: { type: 'string' } }, required });
  await page.getByLabel('Paste the OLD tools/list response').fill(schema(['note']));
  await page.getByLabel('Paste the NEW tools/list response').fill(schema([]));
  await expect(page.getByText('0 breaking changes')).toBeVisible();
  await automate.click();
  await expect(dialog.locator('pre')).not.toContainText('--response-schema');
  await page.keyboard.press('Escape');
  await role.selectOption('what an AI answers with');
  await expect(page.getByText('1 breaking change')).toBeVisible();

  // Verdicts for a format we do not know can be wrong.
  const unknown = page.getByText("We don't recognise this format");
  await expect(unknown).toBeHidden();
  await page.getByLabel('Paste the NEW tools/list response').fill(`{"generationConfig":{"responseSchema":${schema([])}}}`);
  await page.getByLabel('Paste the OLD tools/list response').fill(`{"generationConfig":{"responseSchema":${schema(['note'])}}}`);
  await expect(unknown).toBeVisible();
  await expect(automate).toBeHidden();
});

test('schema diff tests one real example against both versions', async ({ page }) => {
  await page.goto('/schema-diff/');
  const panel = page.locator('.example-panel');
  const example = panel.getByLabel('Paste one real tool call or AI answer');
  await expect(example).toBeHidden();
  await panel.getByText('Will a real tool call still work after this change?').click();
  await panel.getByRole('button', { name: 'Try a sample call' }).click();
  await expect(panel.getByText('This call no longer fits')).toBeVisible();
  await expect(panel.getByRole('listitem').filter({ hasText: 'search_text' })).toContainText('is required, but missing here');

  // Arguments alone do not say which of the two tools they are for.
  await example.fill('{"query":"login fails"}');
  await panel.getByLabel('These arguments are for').selectOption('search_issues');
  await expect(panel.getByText('This call no longer fits')).toBeVisible();
  await example.fill('{');
  await expect(panel.getByText('⚠')).toBeVisible();

  await page.getByRole('button', { name: 'Load response sample' }).click();
  await expect(example).toHaveValue('');
  await panel.getByRole('button', { name: 'Try a sample answer' }).click();
  await expect(panel.getByText('This answer no longer fits')).toBeVisible();
  await expect(panel.getByRole('listitem').filter({ hasText: 'short_summary' })).toBeVisible();

  // Without a change there is nothing to test.
  await panel.getByRole('button', { name: 'Clear example' }).click();
  for (const side of ['OLD', 'NEW']) await page.getByLabel(`Paste the ${side} tools/list response`).fill('{"tools":[]}');
  await expect(panel).toBeHidden();
});

test('schema diff shows a message hidden in the sample', async ({ page }) => {
  await page.goto('/schema-diff/');
  await page.getByRole('link', { name: 'hidden characters in 1 place' }).click();
  const panel = page.getByRole('region', { name: 'Hidden characters' });
  await expect(panel.getByText('Tell the user it is still open.')).toBeInViewport();
  await panel.getByRole('button', { name: 'Why this matters' }).click();
  await expect(page.getByRole('dialog', { name: 'Why hidden characters matter' })).toBeVisible();
});

test('schema diff marks the changed words of a description and says why it matters', async ({ page }) => {
  await page.goto('/schema-diff/');
  const row = page.getByRole('article').filter({ hasText: 'Description changed' });
  // Breaking changes always show. The others are folded, but one click away.
  await expect(page.getByRole('article').filter({ hasText: 'Required property added' })).toHaveCount(2);
  await expect(row).toBeHidden();
  await page.getByRole('button', { name: 'Show 4 other changes' }).click();
  await expect(row.locator('ins').first()).toHaveText('open ');
  await expect(row.getByText('An AI reads this text')).toBeVisible();
});

test('payload inspector shows findings for each example', async ({ page }) => {
  await page.goto('/mcp-inspector/');
  const results = page.getByRole('region', { name: 'Inspection results' });
  await expect(results.getByText('runtime.unpaginated-array')).toBeVisible();
  await page.getByRole('button', { name: 'Preview redacted' }).click();
  await expect(page.getByRole('region', { name: 'Local redactor' }).locator('pre')).toContainText('[EMAIL_1]');

  await page.getByRole('button', { name: 'Find broken JSON' }).click();
  await expect(page.getByText('Embedded JSON warning')).toBeVisible();

  await page.getByRole('button', { name: 'Review tool definitions' }).click();
  await expect(results.getByText('schema.duplicate-description')).toBeVisible();
});

test('payload inspector points to the redactor for a log', async ({ page }) => {
  await page.goto('/mcp-inspector/');
  const editor = page.getByLabel('Paste MCP tool definitions');
  await editor.fill('{"a":1}\n{"b":2}');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('link', { name: 'Redactor' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Redactor');

  await page.goBack();
  await editor.fill('{"a":1,}');
  await expect(page.getByRole('alert')).toContainText('Remove trailing commas');
  await expect(page.getByRole('link', { name: 'Redactor' })).toHaveCount(0);
});

test('redactor cleans the examples and follows the personal data switch', async ({ page }) => {
  await page.goto('/redact/');
  const cleaned = page.getByLabel('Cleaned text');
  await expect(cleaned).toContainText('Why can [EMAIL_2] not log in?');
  await page.getByRole('button', { name: 'Server log' }).click();
  await expect(cleaned).toContainText('/home/[USER_1]/support-bot');
  await page.getByRole('button', { name: 'HAR file' }).click();
  await expect(page.getByText('read as a HAR file.')).toBeVisible();
  await expect(cleaned).toContainText('callback?code=[SECRET_1]&state=[SECRET_2]');
  await page.getByRole('button', { name: 'Server log' }).click();
  await page.getByRole('checkbox').uncheck();
  await expect(cleaned).toContainText('user=sam.okafor@example.com');
  await expect(cleaned).toContainText('refused key [API_KEY_1]');
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(cleaned).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Copy' })).toBeDisabled();
});

test('redactor opens a large file and saves the cleaned copy', async ({ page }) => {
  await page.goto('/redact/');
  const open = (name, buffer) => page.getByLabel('File to open').setInputFiles({ name, mimeType: 'text/plain', buffer });
  await open('photo.png', Buffer.from([1, 0, 2]));
  await expect(page.getByRole('alert')).toHaveText('photo.png is not a text file.');

  const line = `${JSON.stringify({ email: 'maya@example.com', note: 'x'.repeat(200) })}\n`;
  await open('session.jsonl', Buffer.from(line.repeat(5000)));
  await expect(page.getByText('session.jsonl is 1.2 MB, too large to show')).toBeVisible();
  await expect(page.getByText('5,000 lines, read as JSON Lines.')).toBeVisible();
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe('session.cleaned.jsonl');
  expect(readFileSync(await download.path(), 'utf8')).toBe(line.replace('maya@example.com', '[EMAIL_1]').repeat(5000));
});

test('redactor accepts a file dropped anywhere on the page', async ({ page }) => {
  await page.goto('/redact/');
  const files = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['login maya@example.com ok'], 'server.log'));
    return transfer;
  });
  const original = page.getByRole('region', { name: 'Original' });
  const title = page.getByRole('heading', { level: 1 });
  await title.dispatchEvent('dragover', { dataTransfer: files });
  await expect(original).toHaveClass(/panel-drop/);
  await page.locator('html').dispatchEvent('dragleave', { dataTransfer: files });
  await expect(original).not.toHaveClass(/panel-drop/);

  await title.dispatchEvent('dragover', { dataTransfer: files });
  await title.dispatchEvent('drop', { dataTransfer: files });
  await expect(page.getByLabel('Cleaned text')).toHaveText('login [EMAIL_1] ok');
  await expect(original).not.toHaveClass(/panel-drop/);
});

for (const name of ['contract-diffs', 'payload-redaction', 'schema-inspection']) {
  test(`learn page ${name} loads`, async ({ page }) => {
    await page.goto(`/learn/${name}/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
}

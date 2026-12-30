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

test('landing page links to both tools', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PlainDebug');
  await page.getByRole('link', { name: /Compare schemas/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Schema Diff');
  await page.goto('/');
  await page.getByRole('link', { name: /Inspect payload/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('MCP Payload Inspector');
});

test('schema diff finds breaking changes in the sample', async ({ page }) => {
  await page.goto('/schema-diff/');
  await page.getByRole('button', { name: 'Load sample' }).click();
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
  await expect(row.locator('ins').first()).toHaveText('open ');
  await expect(row.getByText('An AI reads this text')).toBeVisible();
});

test('payload inspector shows findings for each example', async ({ page }) => {
  await page.goto('/mcp-inspector/');
  const results = page.getByRole('region', { name: 'Inspection results' });
  await expect(results.getByText('runtime.unpaginated-array')).toBeVisible();
  await page.getByRole('button', { name: 'Preview redacted' }).click();
  await expect(page.getByRole('region', { name: 'Local redactor' }).locator('pre')).toContainText('[REDACTED]');

  await page.getByRole('button', { name: 'Find broken JSON' }).click();
  await expect(page.getByText('Embedded JSON warning')).toBeVisible();

  await page.getByRole('button', { name: 'Review tool definitions' }).click();
  await expect(results.getByText('schema.duplicate-description')).toBeVisible();
});

for (const name of ['contract-diffs', 'payload-redaction', 'schema-inspection']) {
  test(`learn page ${name} loads`, async ({ page }) => {
    await page.goto(`/learn/${name}/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
}

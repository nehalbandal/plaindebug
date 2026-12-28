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

test('payload inspector analyzes both samples in its worker', async ({ page }) => {
  await page.goto('/mcp-inspector/');
  const results = page.getByRole('region', { name: 'Inspection results' });
  await expect(results.getByText('Payload Size')).toBeVisible();
  await page.getByRole('button', { name: 'Load Runtime Sample' }).click();
  await expect(results.getByText('Payload Parts')).toBeVisible();
});

for (const name of ['contract-diffs', 'payload-redaction', 'schema-inspection']) {
  test(`learn page ${name} loads`, async ({ page }) => {
    await page.goto(`/learn/${name}/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
}

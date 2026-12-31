import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

test('renders CI triggers and the shared modal copy control in their intended locations', async (t) => {
  const server = await createServer({
    configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  t.after(() => server.close());

  const { default: App } = await server.ssrLoadModule('/src/App.tsx');
  const markup = renderToStaticMarkup(createElement(App));
  const header = markup.slice(markup.indexOf('<header'), markup.indexOf('</header>'));
  const actionStack = markup.slice(
    markup.indexOf('<div class="intro-action-stack">'),
    markup.indexOf('</section>', markup.indexOf('<section class="intro">')),
  );
  const codeContainer = markup.match(/<div class="automation-code-container">([\s\S]*?)<\/div>/)?.[1];

  assert.doesNotMatch(header, /Run in Git checks/);
  assert.match(actionStack, /automation-trigger[^>]*aria-controls="automation-dialog"[^>]*>[\s\S]*?Run in Git checks/);
  assert.ok(actionStack.indexOf('Run in Git checks') < actionStack.indexOf('Load tool sample'));
  assert.match(markup, /automation-result-link[^>]*aria-controls="automation-dialog"[^>]*>Automate this check in CI →/);
  assert.equal((markup.match(/aria-controls="automation-dialog"/g) ?? []).length, 2);
  assert.match(codeContainer ?? '', /<button type="button" class="automation-code-copy" aria-label="Copy CLI \/ stdin snippet"/);
  assert.match(codeContainer ?? '', /<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">/);
});

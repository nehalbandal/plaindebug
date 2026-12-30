import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { checkPublishFolder } from './check-publish-folder.mjs';

let root;

function write(path, content = '') {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function configure(directory) {
  write(
    'wrangler.jsonc',
    `{
      // comment
      "$schema": "https://example.com/schema.json",
      "assets": { "directory": "${directory}", },
    }`,
  );
}

const page = (script) => `<script type="module" src="${script}"></script>`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'publish-folder-'));
  configure('./dist');
  mkdirSync(join(root, 'apps/web/public/learn/guide'), { recursive: true });

  // What the landing page build produces on its own.
  for (const folder of ['dist', 'apps/web/dist']) {
    write(`${folder}/_headers`);
    write(`${folder}/index.html`, page('/assets/web.js'));
    write(`${folder}/assets/web.js`);
    write(`${folder}/learn/guide/index.html`, '<link rel="stylesheet" href="../learn.css">');
    write(`${folder}/learn/learn.css`);
  }

  // What assembling adds to the root dist/.
  for (const tool of ['schema-diff', 'mcp-inspector', 'redact']) {
    write(`dist/${tool}/index.html`, page(`/${tool}/assets/app.js`));
    write(`dist/${tool}/assets/app.js`);
  }
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test('passes when every page and the files it loads are present', () => {
  assert.deepEqual(checkPublishFolder(root).problems, []);
});

test('fails when wrangler.jsonc publishes only the landing page', () => {
  configure('./apps/web/dist');
  assert.deepEqual(checkPublishFolder(root).problems, [
    'missing schema-diff/index.html',
    'missing mcp-inspector/index.html',
    'missing redact/index.html',
  ]);
});

test('fails when a page loads a file that was not published', () => {
  rmSync(join(root, 'dist/schema-diff/assets/app.js'));
  assert.deepEqual(checkPublishFolder(root).problems, [
    'schema-diff/index.html loads schema-diff/assets/app.js, which is missing',
  ]);
});

test('fails when the publish folder does not exist', () => {
  configure('./missing');
  assert.equal(checkPublishFolder(root).problems.length, 6);
});

test('fails when a page grows past the size limit', () => {
  const limit = 20 * 1024;
  write('dist/learn/guide/index.html', 'x'.repeat(limit));
  assert.deepEqual(checkPublishFolder(root).problems, []);

  write('dist/learn/guide/index.html', 'x'.repeat(limit + 1));
  assert.deepEqual(checkPublishFolder(root).problems, [
    'learn/guide/index.html is 20481 bytes, over the 20480 limit for uncompressed HTML',
  ]);
});

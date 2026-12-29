import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { exampleFiles, nextVersion, setVersion } from './release.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const readJson = (root, path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

test('works out the next version and refuses to go backwards', () => {
  assert.equal(nextVersion('0.1.2', 'patch'), '0.1.3');
  assert.equal(nextVersion('0.1.2', 'minor'), '0.2.0');
  assert.equal(nextVersion('0.1.2', 'major'), '1.0.0');
  assert.equal(nextVersion('0.1.2', '0.10.0'), '0.10.0');
  for (const request of ['0.1.2', '0.1.1', 'next', '', undefined]) {
    assert.throws(() => nextVersion('0.1.2', request));
  }
});

test('updates both packages and the examples together', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'plaindebug-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = {
    'packages/core/package.json': '{ "name": "@plaindebug/core", "version": "0.1.2" }',
    'packages/cli/package.json':
      '{ "version": "0.1.2", "dependencies": { "@plaindebug/core": "0.1.2" } }',
    ...Object.fromEntries(exampleFiles.map((path) => [path, 'npx --yes @plaindebug/cli@0.1 - a.json\n'])),
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }

  assert.equal(setVersion(root, 'minor'), '0.2.0');

  assert.equal(readJson(root, 'packages/core/package.json').version, '0.2.0');
  const cli = readJson(root, 'packages/cli/package.json');
  assert.equal(cli.version, '0.2.0');
  assert.equal(cli.dependencies['@plaindebug/core'], '0.2.0');
  for (const path of exampleFiles) {
    assert.match(readFileSync(join(root, path), 'utf8'), /@plaindebug\/cli@0\.2 /);
  }
});

// Guards a bump made by hand, which would otherwise publish a mismatched pair.
test('keeps the published packages and the examples on one version', () => {
  const { version } = readJson(repo, 'packages/core/package.json');
  const cli = readJson(repo, 'packages/cli/package.json');
  assert.equal(cli.version, version);
  assert.equal(cli.dependencies['@plaindebug/core'], version);
  const [major, minor] = version.split('.');
  for (const path of exampleFiles) {
    const pins = readFileSync(resolve(repo, path), 'utf8').match(/@plaindebug\/cli@[\d.]+/g);
    assert.deepEqual([...new Set(pins)], [`@plaindebug/cli@${major}.${minor}`], path);
  }
});

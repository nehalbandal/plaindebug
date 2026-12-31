// Sets the version of the published packages: npm run release:version -- <patch|minor|major|x.y.z>
// Merging the result into master publishes it. See docs/RELEASING.md.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Files that tell users which CLI version to run, pinned to major.minor.
export const exampleFiles = ['.github/workflows/mcp-contract-gate.yml', 'apps/schema-diff/src/response-schema-gate.yml', 'packages/cli/README.md'];

const versionPattern = /^\d+\.\d+\.\d+$/;

export function nextVersion(current, request) {
  const [major, minor, patch] = current.split('.').map(Number);
  const named = {
    major: `${major + 1}.0.0`,
    minor: `${major}.${minor + 1}.0`,
    patch: `${major}.${minor}.${patch + 1}`,
  };
  const next = Object.hasOwn(named, request) ? named[request] : request;
  if (!versionPattern.test(next ?? '')) {
    throw new Error('Give patch, minor, major or a version such as 0.2.0.');
  }
  if (next.localeCompare(current, 'en', { numeric: true }) <= 0) {
    throw new Error(`${next} is not higher than the current version, ${current}.`);
  }
  return next;
}

function editFile(path, edit) {
  writeFileSync(path, edit(readFileSync(path, 'utf8')));
}

function editJson(path, edit) {
  editFile(path, (text) => {
    const data = JSON.parse(text);
    edit(data);
    const newline = text.includes('\r\n') ? '\r\n' : '\n';
    return `${JSON.stringify(data, null, 2)}\n`.replace(/\n/g, newline);
  });
}

export function setVersion(root, request) {
  const corePath = resolve(root, 'packages/core/package.json');
  const version = nextVersion(JSON.parse(readFileSync(corePath, 'utf8')).version, request);
  editJson(corePath, (data) => { data.version = version; });
  editJson(resolve(root, 'packages/cli/package.json'), (data) => {
    data.version = version;
    data.dependencies['@plaindebug/core'] = version;
  });
  const [major, minor] = version.split('.');
  for (const path of exampleFiles) {
    editFile(resolve(root, path), (text) =>
      text.replace(/@plaindebug\/cli@\d+\.\d+/g, `@plaindebug/cli@${major}.${minor}`));
  }
  return version;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  try {
    const version = setVersion(root, process.argv[2]);
    execSync('npm install --package-lock-only --ignore-scripts', { cwd: root, stdio: 'inherit' });
    console.log(`\nVersion set to ${version}. Commit this on a branch and open a pull request.`);
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  }
}

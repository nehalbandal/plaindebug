// Checks that the folder Cloudflare publishes holds the whole site, with no page too large.
// Run after `npm run build:all`.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Pages are served uncompressed (see "Page size" in docs/DEPLOYMENT.md).
const maxPageBytes = 20 * 1024;

// wrangler.jsonc may contain comments and trailing commas, which JSON.parse rejects.
// Strings are matched first so that "https://..." is not mistaken for a comment.
function parseJsonc(text) {
  const withoutComments = text.replace(
    /("(?:\\.|[^"\\])*")|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    (_match, string) => string ?? '',
  );
  return JSON.parse(
    withoutComments.replace(
      /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g,
      (_match, string) => string ?? '',
    ),
  );
}

function requiredPages(root) {
  const learn = readdirSync(resolve(root, 'apps/web/public/learn'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `learn/${entry.name}/index.html`);
  return ['index.html', 'schema-diff/index.html', 'mcp-inspector/index.html', 'redact/index.html', ...learn];
}

// Local scripts and stylesheets or icons that a page loads, relative to the publish folder.
function loadedFiles(page, html) {
  const references = html.matchAll(/<(?:script\b[^>]*?\ssrc|link\b[^>]*?\shref)="([^"]+)"/g);
  return [...references]
    .map(([, url]) => url.split(/[?#]/)[0])
    .filter((url) => url && !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url))
    .map((url) => posix.join('/', url.startsWith('/') ? '' : posix.dirname(page), url).slice(1));
}

export function checkPublishFolder(root) {
  const config = parseJsonc(readFileSync(resolve(root, 'wrangler.jsonc'), 'utf8'));
  const directory = config.assets?.directory;
  if (!directory) return { directory, problems: ['wrangler.jsonc has no assets.directory'] };

  const output = resolve(root, directory);
  const isFile = (path) => {
    const full = resolve(output, path);
    return existsSync(full) && statSync(full).isFile();
  };
  const problems = [];

  // _headers carries the security headers for every route.
  if (!isFile('_headers')) problems.push('missing _headers');

  for (const page of requiredPages(root)) {
    if (!isFile(page)) {
      problems.push(`missing ${page}`);
      continue;
    }
    const { size } = statSync(resolve(output, page));
    if (size > maxPageBytes) {
      problems.push(`${page} is ${size} bytes, over the ${maxPageBytes} limit for uncompressed HTML`);
    }
    for (const file of loadedFiles(page, readFileSync(resolve(output, page), 'utf8'))) {
      if (!isFile(file)) problems.push(`${page} loads ${file}, which is missing`);
    }
  }

  return { directory, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { directory, problems } = checkPublishFolder(process.cwd());
  if (problems.length > 0) {
    console.error(`Publish folder "${directory}" has problems:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error('See docs/DEPLOYMENT.md.');
    process.exit(1);
  }
  console.log(`Publish folder "${directory}" is complete.`);
}

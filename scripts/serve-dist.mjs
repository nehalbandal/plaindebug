// Serves the built dist/ the way Cloudflare does, including the _headers rules,
// so that smoke tests run under the same Content-Security-Policy as the live site.
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const root = resolve('dist');
const port = Number(process.env.PORT ?? 4173);
const types = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
};

const rules = [];
for (const line of readFileSync(resolve(root, '_headers'), 'utf8').split(/\r?\n/)) {
  if (line.startsWith('/')) {
    rules.push({ path: line.trim(), headers: [] });
  } else if (line.includes(':')) {
    const colon = line.indexOf(':');
    rules.at(-1)?.headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
}
const matches = (rule, path) => (rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : path === rule);

createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  const file = resolve(root, `.${pathname}`, pathname.endsWith('/') ? 'index.html' : '');
  try {
    if (!file.startsWith(root + sep)) throw new Error('Outside dist');
    const body = await readFile(file);
    for (const rule of rules.filter((item) => matches(item.path, pathname))) {
      for (const [name, value] of rule.headers) response.setHeader(name, value);
    }
    response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    response.end(body);
  } catch {
    response.statusCode = 404;
    response.end('Not found');
  }
}).listen(port, '127.0.0.1');

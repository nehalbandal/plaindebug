import { cp, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd();
const output = resolve(root, 'dist');

await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, 'mcp-inspector'), { recursive: true });
await mkdir(resolve(output, 'schema-diff'), { recursive: true });
await cp(resolve(root, 'apps/web/dist'), output, { recursive: true });
await cp(
  resolve(root, 'apps/mcp-debugger/dist'),
  resolve(output, 'mcp-inspector'),
  { recursive: true },
);
await rm(resolve(output, 'mcp-inspector', '_headers'), { force: true });
await cp(
  resolve(root, 'apps/schema-diff/dist'),
  resolve(output, 'schema-diff'),
  { recursive: true },
);

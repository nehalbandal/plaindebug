import { cp, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd();
const output = resolve(root, 'dist');

await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, 'mcp-debugger'), { recursive: true });
await mkdir(resolve(output, 'schema-diff'), { recursive: true });
await mkdir(resolve(output, 'context-budget'), { recursive: true });
await cp(resolve(root, 'apps/web/dist'), output, { recursive: true });
await cp(
  resolve(root, 'apps/mcp-debugger/dist'),
  resolve(output, 'mcp-debugger'),
  { recursive: true },
);
await rm(resolve(output, 'mcp-debugger', '_headers'), { force: true });
await cp(
  resolve(root, 'apps/schema-diff/dist'),
  resolve(output, 'schema-diff'),
  { recursive: true },
);
await cp(
  resolve(root, 'apps/context-budget/dist'),
  resolve(output, 'context-budget'),
  { recursive: true },
);

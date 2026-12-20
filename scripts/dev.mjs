import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const root = process.cwd();
const viteCli = resolve(root, 'node_modules/vite/bin/vite.js');
const webPort = Number(process.env.WEB_PORT || 5173);
const servers = [
  {
    cwd: resolve(root, 'apps/web'),
    args: [
      '--host',
      '127.0.0.1',
      '--port',
      String(webPort),
      '--strictPort',
      '--bypass-lock',
    ],
  },
  {
    cwd: resolve(root, 'apps/mcp-debugger'),
    args: [
      '--host',
      '127.0.0.1',
      '--port',
      '5174',
      '--strictPort',
      '--bypass-lock',
    ],
  },
  {
    cwd: resolve(root, 'apps/schema-diff'),
    args: [
      '--host',
      '127.0.0.1',
      '--port',
      '5175',
      '--strictPort',
      '--bypass-lock',
    ],
  },
  {
    cwd: resolve(root, 'apps/context-budget'),
    args: [
      '--host',
      '127.0.0.1',
      '--port',
      '5176',
      '--strictPort',
      '--bypass-lock',
    ],
  },
];

const children = [];
let stopping = false;

function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  for (const child of children) child.kill();
}

for (const server of servers) {
  const child = spawn(process.execPath, [viteCli, ...server.args], {
    cwd: server.cwd,
    stdio: 'inherit',
  });
  children.push(child);
  child.on('error', (error) => {
    console.error('Failed to start Vite dev server:', error);
    stop(1);
  });
  child.on('exit', (code) => {
    if (!stopping) stop(code ?? 1);
  });
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

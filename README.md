# Agent DevTools

Agent DevTools is a zero-upload umbrella for local-first tools that help developers inspect and improve AI-agent workflows. It is a separate project from [aiworkbench.dev](https://aiworkbench.dev).

The existing MCP Payload Debugger lives in [`apps/mcp-debugger`](./apps/mcp-debugger). The `apps/web` workspace is a lightweight landing page for the umbrella.

## Local Development and Deployment

From the repository root:

```bash
npm install
npm run dev
```

This starts the landing page and debugger together; open the landing page at `http://localhost:5173` and the debugger link at `/mcp-debugger/`. To build both apps into the root Worker’s static-assets directory, run:

```bash
npm run build:all
```

Deploy the resulting `dist` directory with the root [`wrangler.jsonc`](./wrangler.jsonc):

```bash
npx wrangler deploy
```

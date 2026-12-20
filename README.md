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

For a Cloudflare Workers Git deployment, configure the repository root as the project root, set the build command to `npm run build:all`, and set the deploy command to:

```bash
npx wrangler deploy --config ./wrangler.jsonc
```

The root Worker config publishes `./dist`. Do not configure Cloudflare to publish `apps/web/dist`; that directory contains only the landing page. After the build, verify `dist/mcp-debugger/index.html` exists before deploying.

Test content
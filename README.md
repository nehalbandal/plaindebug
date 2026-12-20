# Agent DevTools

Agent DevTools is a zero-upload umbrella for local-first tools that help developers inspect and improve AI-agent workflows. It is a separate project from [aiworkbench.dev](https://aiworkbench.dev).

The MCP Payload Debugger and Schema Diff & Redactor live in [`apps/mcp-debugger`](./apps/mcp-debugger) and [`apps/schema-diff`](./apps/schema-diff). The `apps/web` workspace is the landing page for the umbrella.

## Local Development and Deployment

From the repository root:

```bash
npm install
npm run dev
```

This starts the landing page, debugger, and schema diff together; open `http://localhost:5173`. The apps are available at `/mcp-debugger/` and `/schema-diff/`. To build all apps into the root Worker’s static-assets directory, run:

```bash
npm run build:all
```

For a Cloudflare Workers Git deployment, configure the repository root as the project root, set the build command to `npm run build:all`, and set the deploy command to:

```bash
npx wrangler deploy --config ./wrangler.jsonc
```

The root Worker config publishes `./dist`. Do not configure Cloudflare to publish `apps/web/dist`; that directory contains only the landing page. After the build, verify `dist/mcp-debugger/index.html` exists before deploying.

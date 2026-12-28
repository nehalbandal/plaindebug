# PlainDebug

Local-first tools for people who build MCP servers: catch breaking tool changes, and strip secrets from payloads before you share them. No uploads, no account.

| Use it as | Where |
| --- | --- |
| Website: schema diff and redactor | [`apps/schema-diff`](./apps/schema-diff) |
| Website: payload inspector | [`apps/mcp-inspector`](./apps/mcp-inspector) |
| Command line | [`packages/cli`](./packages/cli) |
| GitHub Actions PR check | [`mcp-contract-gate.yml`](./.github/workflows/mcp-contract-gate.yml) |

The shared comparison and redaction logic is in [`packages/core`](./packages/core), and the landing page is in [`apps/web`](./apps/web).

## Local development

From the repository root:

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. The tools are at `/schema-diff/` and `/mcp-inspector/`.

```bash
npm test
npm run typecheck
npm run build:all
```

## Deployment

For a Cloudflare Workers Git deployment, set the project root to the repository root, the build command to `npm run build:all`, and the deploy command to:

```bash
npx wrangler deploy --config ./wrangler.jsonc
```

This publishes `./dist`, which holds the landing page and both tools. Do not publish `apps/web/dist`, which holds only the landing page.

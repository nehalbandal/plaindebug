# PlainDebug

Tools for AI developers. PlainDebug solves two problems: catching changes that break an AI system, and redacting secrets from debugging data before it is shared. It runs in the user's browser or CI, with no login and no uploads.

It ships three ways: the website (plaindebug.com, on Cloudflare), a CLI, and a GitHub Actions PR check.

**Direction:** scope is set by problem, not by protocol. MCP is the starting point; RAG, agent, testing and LLM work count when they hit one of the two problems. If an idea falls outside both, say so and ask rather than rejecting it.

Scope is set by `docs/PROBLEM_STATEMENT.md` (problems, non-goals) and `docs/PHILOSOPHY.md` (the four-question feature gate). Read both before proposing or building a feature.

Read these only when the task needs them:

- `docs/DIFF_RULES.md`: before changing how changes are classified.
- `docs/problems/`: one plain-language page per problem we solve. Add or update a page when a feature changes what we solve, and read `provider-refusals.md` before changing provider rules or `hidden-characters.md` before changing which characters are flagged.
- `docs/DEPLOYMENT.md`: before touching `wrangler.jsonc` or build settings, or when a deploy fails.
- `docs/RELEASING.md`: before changing a package version or the release job.
- `docs/ROADMAP.md`: when choosing or proposing what to work on next, and before a large change to a file listed under its "Split on the next big edit".

## The user

Nehal is the solo maintainer and is new to Claude Code. Explain what a change does and why in plain terms.

## Layout

| Path | What it is |
| --- | --- |
| `packages/core` (`@plaindebug/core`) | Diff, change explanations, word comparison, provider warnings, hidden characters, redaction, Markdown summary. All contract and redaction logic lives here. |
| `packages/cli` (`@plaindebug/cli`, bin `plaindebug-diff`) | Wraps core: files or stdin, exit codes. Compares two tool lists, or cleans one file with `redact`. |
| `apps/web` | Landing page at `/`; static articles in `public/learn/`. |
| `apps/schema-diff` | Served at `/schema-diff/`. |
| `apps/mcp-inspector` | Payload inspector, served at `/mcp-inspector/`. Analyzes in a Web Worker. |
| `apps/redactor` | Cleans logs, AI session files and JSON before sharing, served at `/redact/`. |
| `scripts/` | `dev.mjs` runs all apps; `assemble-worker-assets.mjs` merges their builds into `dist/`. |
| `e2e/` | Smoke tests that open each page in a browser. |
| `.github/workflows/provider-docs.yml` | Weekly check that provider docs still match our warning rules. |
| `.github/workflows/mcp-contract-gate.yml` | PR check, written as a template for users. |

## Commands

Run from the repo root (npm workspaces).

- Install: `npm install`
- Dev: `npm run dev`, then open `http://localhost:5173`
- Test: `npm test`, or one package: `npm --workspace=packages/core test`
- Typecheck: `npm run typecheck`
- Lint: `npm run lint` (warnings fail)
- Production build: `npm run build:all`
- Smoke tests: `npm run test:smoke` after a build; set `SMOKE_URL` to check a deployed site. First run needs `npx playwright install chromium`.
- CLI: `npm run build:core && npm run build:cli`, then `node packages/cli/dist/index.js <old.json> <new.json>`

Apps and the CLI import core's built output, so run `npm run build:core` after changing core.

Node is pinned in `.nvmrc`. CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests, the production build and the smoke tests on every pull request. A second job runs the CLI tests on Node 20, the oldest version the published packages support.

## Browser testing

Use the `playwright-cli` skill. Nehal often has `npm run dev` running already: check ports 5173-5176 before starting a server, and leave their server running. Run `playwright-cli` from the scratchpad folder so its output stays out of the repo.

## Rules

- **Deterministic:** same input, same output. No LLM calls in core or CI checks.
- **Privacy:** user payloads, secrets and schemas never leave the device. No telemetry, external fonts or CDN requests.
- **One engine:** apps and CLI import diff and redaction from core rather than copying it.
- **Exit codes:** `0` pass, `1` breaking changes, `2` usage or input error.
- **PR summaries stay scannable:** breaking changes first, no raw JSON values or token counts. Naming an added or removed `enum` value is fine.
- **Stack:** strict TypeScript, React and Vite. Tailwind is used only in `apps/mcp-inspector`.

## Deployment

- The root `wrangler.jsonc` is the only Cloudflare config. Its `name` (`agent-devtools`) identifies the live Worker; keep it.
- Security headers for every route are in `apps/web/public/_headers`. A new route needs an entry there.
- A new app must be added to `build:all`, `scripts/dev.mjs`, `scripts/assemble-worker-assets.mjs` and the proxy in `apps/web/vite.config.ts`.
- A new learn page must be added to the route pattern in `apps/web/vite.config.ts`.
- Page HTML is served uncompressed. `npm run check:publish` fails a page over 20 KB (`docs/DEPLOYMENT.md`, "Page size").

## Working style

- Stay within the requested task; suggest other improvements instead of making them.
- Skip `node_modules/`, `dist/` and lockfiles.
- For narrow edits, read the files involved rather than searching the whole repo.
- Run tests for the package you changed before finishing.
- Keep replies short: what changed, and anything that needs a decision.

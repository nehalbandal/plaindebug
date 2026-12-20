# Context & Token Budget Visualizer

A client-only planner for estimating prompt context usage across system instructions, MCP tool declarations, memory, retrieved context, conversation history, and custom buckets.

## Features

- Select a 128K, 200K, 1M, or custom context window and reserve tokens for the model response.
- Enable or disable individual context buckets and add or remove custom buckets.
- Inspect approximate token totals, remaining input capacity, budget overflow, and a color-coded usage bar.
- Parse MCP tool arrays and `tools` / `result.tools` envelopes to compare individual declaration costs.
- Use a deterministic local prose/JSON estimator in Balanced or Conservative (+15%) mode.
- Review the largest contributors and rule-based trim suggestions, including verbose descriptions and pretty-printed JSON savings.
- Minify tool declaration JSON in place and see the updated budget immediately.
- Estimate input costs from a user-entered price and calls per day; copy a Markdown budget report.

## Privacy and estimator limits

The app makes no backend, telemetry, tokenizer API, external font, or CDN requests. Prompt content stays in the current browser tab and is not persisted. Cloudflare serves the route with `connect-src 'none'`, `object-src 'none'`, `frame-ancestors 'none'`, and `base-uri 'self'`.

Token totals are approximate and deterministic, not provider tokenizer counts. Balanced mode applies a lightweight word/punctuation estimate for prose and a denser punctuation/whitespace estimate for JSON. Conservative mode adds a 15% safety margin. Cost calculations use only the entered price and token estimate.

## Development

From the monorepo root:

```bash
npm install
npm run dev:context-budget
```

Open [http://localhost:5176/context-budget/](http://localhost:5176/context-budget/). The Vite server pins port `5176` with `strictPort: true`. To run it behind the landing-page proxy with the other apps, use `npm run dev` and open [http://localhost:5173](http://localhost:5173).

## Tests and build

Run the local estimator, tool parser, budget math, minification, and suggestion tests:

```bash
npm --workspace=apps/context-budget test
```

Type-check and build this app alone:

```bash
npm --workspace=apps/context-budget run typecheck
npm --workspace=apps/context-budget run build
```

The root `npm run build:all` command includes this workspace and assembles it into `dist/context-budget/`, served from `/context-budget/`.

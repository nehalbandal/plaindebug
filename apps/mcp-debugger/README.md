# LLM & MCP Payload Debugger

A zero-upload, client-side debugger and optimization advisor for inspecting token bloat in MCP `tools/list` definitions and `tools/call` results before they hit your context window.

**Live demo:** https://mcp-payload-debugger.nihalbandal9.workers.dev/

## Why This Exists
Tool definitions (`tools/list`, OpenAI `tools`, Anthropic `tools`) and oversized runtime responses silently eat context budget—especially when teams ship verbose descriptions, duplicated guidance, deeply nested schemas, unpaginated rows, or pretty-printed JSON. Most quick counters either send payloads to a server or give a single aggregate number instead of telling you *which* tool, field, or result is actually costing tokens.

## Key Features
- **Zero-upload privacy & CSP enforcement:** Runs completely in the browser with `connect-src 'none'`, `object-src 'none'`, and `frame-ancestors 'none'` so schemas never leave your machine.
- **Web Worker token attribution:** Tokenizes and walks JSON paths off the main thread, breaking down per-tool totals, share of payload, `desc` / `schema` / `overhead` splits, and top offending fields.
- **Multi-format normalization:** Handles MCP `tools/list` (`result.tools` or `tools`), OpenAI function calling arrays, Anthropic `input_schema` arrays, and raw JSON fallbacks.
- **Runtime response mode:** Auto-detects MCP `tools/call` results or lets you force schema/runtime analysis; attributes content blocks and parsed JSON, with deterministic checks for unpaginated arrays, repeated keys, oversized text, and inline blobs.
- **Non-mutating two-layer validation:** Validates the outer JSON-RPC envelope separately from embedded `content[].text` JSON strings—reporting outer errors as blocking and embedded JSON issues as non-blocking warnings with actionable hints.
- **Deterministic lint rules & action plan:** Flags duplicate descriptions, oversized tools/descriptions, deep schema nesting, undocumented nested properties, and whitespace bloat, distinguishing semantics-preserving fixes from contract changes.
- **Evidence-based savings & disclosures:** Separates byte deltas from tokenizer-verified outer whitespace deltas, tracks modeled vs. verified savings after `Apply to Editor`, and hides cache/overlap assumptions behind a collapsible `Details / Assumptions` drawer.
- **Safe formatting minifier & diff:** Strips lossless outer JSON whitespace without mutating embedded `content[].text`, previews before/after diffs, copies minified output, or applies it directly to the editor.
- **Encoding switcher (estimated):** Toggle between `claude`, `o200k_base`, and `cl100k_base` via `ai-tokenizer` (counts are local estimates, not provider billing APIs).

## Tech Stack
- React, TypeScript, Vite, Tailwind CSS
- `ai-tokenizer` (client-side encoding estimation)
- Web Workers (`src/workers/tokenizer.worker.ts`)
- Cloudflare Workers + Static Assets (`public/_headers` CSP)

## Local Development

From the monorepo root:

```bash
npm install
npm run dev:mcp
npm run typecheck
npm run build:mcp
```

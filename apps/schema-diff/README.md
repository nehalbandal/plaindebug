# Schema Diff & Redactor

A client-only JSON-RPC / MCP tool-schema comparison utility. Paste an older payload and a candidate payload to inspect semantic changes, estimate payload weight, and copy redacted JSON for sharing.

## Features

- Compare single JSON Schema objects, MCP `tools/list` arrays, JSON-RPC envelopes, and arbitrary JSON payloads.
- Classify changes that can break callers as breaking: removed tools or properties, newly required inputs without a default, added or tightened limits, removed `anyOf`/`oneOf` options, removed input schemas, narrowed input types, restricted or removed input values, and inputs closed to extra properties. `outputSchema` is judged from the reader's side: a field no longer guaranteed, a wider type or a removed output schema is breaking, while new enum values are not. Tools are matched by name, including OpenAI-style `function.name`. The full rules are in [`docs/DIFF_RULES.md`](../../docs/DIFF_RULES.md).
- Report an `inputSchema` or `outputSchema` without `type: "object"` at its top level as breaking, because apps then refuse the whole tool list. MCP 2026-07-28 allows it for outputs, so a dropdown then asks for the oldest MCP version your users' apps support.
- Say when a pasted list is only one page (`nextCursor`), so the comparison may be incomplete.
- Warn when Anthropic or OpenAI is likely to refuse a tool in the new list, even though it is valid MCP. The warnings also appear in the copied summary. [Why this happens](../../docs/problems/provider-refusals.md).
- Show characters in the new list that people can't see but an AI can read, and any message they spell. [Why this matters](../../docs/problems/hidden-characters.md).
- Say in one sentence why each change matters.
- List what is checked, and what is not, under "What we check".
- Surface description edits and other non-schema key changes as metadata, and mark which words of a description were added or removed. Long unchanged stretches are shortened to "…".
- Estimate token weight locally using a deterministic serialized-character-count divided by four heuristic. The estimate is for comparison only, not a provider tokenizer count.
- Find the three largest positive string or value-size contributors to the candidate payload.
- Copy a Markdown change summary or either side as redacted JSON.
- Load a sample showing a renamed field, new required parameters, a widened type, an added enum value, a description that now says something narrower, and a new tool that providers are likely to refuse and that hides a message.

## Privacy and redaction

The app parses and compares payloads in the browser. It has no application backend, telemetry, external font, CDN, or network API requests, and it does not persist editor contents. The deployed route has a strict Content Security Policy with `connect-src 'none'`.

The redactor always masks bearer credentials, JWTs, common vendor key formats (such as OpenAI, GitHub, AWS and Slack), plus values under keys containing `password`, `passwd`, `secret`, `token`, `authorization`, or `apikey`. Token counts such as `max_tokens` and tokenizer names are kept. The optional PII setting also masks email addresses, IPv4 addresses, UUIDs, US social security numbers, the user name in folder paths such as `/home/maya`, and phone numbers written with a `+` country code or in North American format such as `415-555-0132`. Unformatted numbers are not detected. Redaction happens on copies; the editor text itself is unchanged. Check the displayed redaction count and review copied output before sharing.

## Development

From the monorepo root:

```bash
npm install
npm run dev:schema-diff
```

Open [http://localhost:5175/schema-diff/](http://localhost:5175/schema-diff/). The Vite server uses port `5175` with `strictPort` enabled. To run it through the landing page’s `/schema-diff/` proxy alongside the other apps, use `npm run dev` and open [http://localhost:5173](http://localhost:5173).

## Tests and build

Run the focused semantic-diff and redactor tests:

```bash
npm --workspace=apps/schema-diff test
```

The Node test runner uses built-in TypeScript stripping and requires Node.js 22.6 or newer. Type-check and build just this app with:

```bash
npm --workspace=apps/schema-diff run typecheck
npm --workspace=apps/schema-diff run build
```

To include the app in the combined Cloudflare Worker assets, run `npm run build:all` from the monorepo root. The app is assembled into `dist/schema-diff/` and deployed at `/schema-diff/` by the root Wrangler configuration.

## Known limitations

- Token counts are a lightweight size heuristic and can differ significantly from model-specific tokenization.
- Generic arrays are compared by index. MCP `tools` arrays are matched by tool name.
- Schema compatibility is inferred from common JSON Schema fields; custom schema keywords may be reported as metadata rather than interpreted semantically.

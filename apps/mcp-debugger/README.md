# MCP Payload Inspector

A client-side, zero-upload tool for inspecting MCP `tools/list` definitions and `tools/call` JSON-RPC payloads.

## Features

- Inspect MCP tool schemas, OpenAI function tools, Anthropic tools, runtime responses, and raw JSON.
- Validate the JSON-RPC envelope and report embedded `content[].text` JSON warnings without changing the input.
- Run deterministic structural lint checks for duplicate or oversized descriptions, deep nesting, undocumented properties, and runtime payload shape.
- View approximate token count, tool or payload-part count, and payload size. Token estimates are local and are not billing figures.
- Safely minify outer JSON formatting, compare the formatted and minified text, copy the result, or apply it to the editor without changing embedded strings.
- Use the `claude`, `o200k_base`, or `cl100k_base` local tokenizer estimate.

All analysis runs in the browser, including tokenization in a Web Worker. The app does not intentionally upload payloads; its deployed CSP disables external connections.

## Local Development

From the monorepo root:

```bash
npm run dev:debugger
npm --workspace=apps/mcp-debugger run build
```

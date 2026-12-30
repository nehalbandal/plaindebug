# MCP Payload Inspector

A client-side, zero-upload tool for inspecting MCP `tools/list` definitions and `tools/call` JSON-RPC payloads.

## Features

- Inspect MCP tool schemas, OpenAI function tools, Anthropic tools, runtime responses, and raw JSON.
- Validate the JSON-RPC envelope and report embedded `content[].text` JSON warnings without changing the input.
- Run deterministic structural lint checks for duplicate or oversized descriptions, deep nesting, and runtime payload shape.
- View tool or payload-part count and payload size.
- Hide common credentials, personal data and values under sensitive names. The same value always gets the same label, such as `[EMAIL_1]`. Preview or copy the result, and read it before sharing.
- Point to the [Redactor](../redactor) when the pasted text is a log or a JSON Lines file.
- Safely minify outer JSON formatting, compare the formatted and minified text, copy the result, or apply it to the editor without changing embedded strings.

All analysis and redaction run in the browser. The app does not intentionally upload payloads; its deployed CSP disables external connections.

## Local Development

From the monorepo root:

```bash
npm run dev:inspector
npm --workspace=apps/mcp-inspector run build
```

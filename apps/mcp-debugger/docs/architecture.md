# Architecture & Diagnostic Invariants

## Design Principles
- **Zero backend & no silent repair:** Parsing, tokenization, and linting run locally in the browser. Invalid JSON is never auto-repaired before validation.
- **Light-first diagnostic hierarchy:** `slate-50` canvas, `slate-200` borders, dark payload editor, compact structural stats, deterministic lint findings, and a sticky editor/minifier column on large viewports.
- **No billing estimates:** The UI reports approximate local token counts only; it does not calculate model pricing or monthly savings.

## Validation & Error Pipeline
1. **Outer JSON parse (`src/utils/validateMcpPayload.ts`):** Strict `JSON.parse` on the input envelope. Failures are blocking and mapped via `src/utils/jsonErrorHint.ts` with line/column information and actionable hints.
2. **Envelope shape check:** Verifies JSON-RPC, tool-list, or runtime response structure without mutating input.
3. **Embedded `content[].text` check:** For strings whose trimmed content starts with `{` or `[`, attempts a secondary `JSON.parse`. Failures surface as non-blocking warnings.

## Local Analysis
- `src/workers/tokenizer.worker.ts` handles tokenizer initialization, parsing/attribution, and deterministic lint analysis off the main thread.
- `src/lint/rules.ts` identifies formatting bloat, duplicate or oversized descriptions, deep schema nesting, undocumented properties, and runtime response patterns.
- `src/components/MinifierDiff.tsx` only removes lossless outer JSON whitespace. Embedded `content[].text` remains unchanged; compare, copy, and apply actions are local.
- Keep tokenizer and worker behavior deterministic. UI changes should not alter the worker message contract or analysis results.

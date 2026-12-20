# Architecture & Diagnostic Invariants

## Design Principles
- **Zero backend & no silent repair:** All parsing, tokenization, linting, and cost modeling execute locally in the browser. Invalid JSON is never auto-repaired before validation so real wire/server bugs are not masked.
- **Light-first diagnostic hierarchy:** `slate-50` canvas, `slate-200` borders, dark payload editor pane, `text-xs` minimum font floor, sticky left editor/minifier column on `lg` viewports, and 3-zone action cards (Header: title/badge + savings; Body: summary; Footer: `Details` + `Copy Spec`).

## Validation & Error Pipeline
1. **Outer JSON parse (`src/utils/validateMcpPayload.ts`):** Strict `JSON.parse` on the input envelope. Failures are blocking and mapped via `src/utils/jsonErrorHint.ts` (line/column extraction plus hints for unescaped control characters, trailing commas, quotes, and truncation).
2. **Envelope shape check:** Verifies JSON-RPC / tool-list / runtime response structure without mutating input.
3. **Embedded `content[].text` check:** For strings whose trimmed content starts with `{` or `[`, attempts a secondary `JSON.parse`. Failures surface as non-blocking warnings so KPIs, minifier previews, and diagnostics remain usable.

## Tokenization, Savings & Confidence
- **Worker-measured deltas:** Outer whitespace savings are verified via `tokenize(original) - tokenize(safeMinifyOuterOnly(original))` in `src/workers/tokenizer.worker.ts`, keeping embedded `content[].text` untouched.
- **Confidence reflects evidence:**
  - `High · measured`: Directly re-tokenized deltas (e.g., outer JSON minification).
  - `Medium · estimated`: Structural heuristics without post-edit tokenization (e.g., schema nesting).
  - `Low · heuristic`: Untested accuracy/runtime impact (e.g., description trimming, `$ref` extraction).
- **Modeled vs. verified savings:** Modeled totals reflect selected items under active preset/cache assumptions; verified token savings update only after `Apply to Editor` triggers re-tokenization (dollar figures remain modeled).
- **Guardrailed modules:** Keep `tokenizer.worker.ts`, `MinifierDiff.tsx`, and `computeDualCost` deterministic and isolated during UI passes.

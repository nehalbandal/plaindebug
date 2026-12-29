# Roadmap

Last updated 2026-12-29. Remove items when they ship.

## Direction

Decided 2026-12-28: scope is set by problem, not by protocol (see `PROBLEM_STATEMENT.md`). MCP is the starting point.

| Problem | Today | Possible extension |
| --- | --- | --- |
| Share debugging data safely | Any JSON document | JSON Lines logs, redaction rules suited to RAG chunks and agent traces |
| Catch changes that break an AI system | MCP, OpenAI and Anthropic tool definitions | Structured-output schemas |

## Open work

Nehal decides what comes next.

- CI tests only Node 26, but the published packages say Node 20 and up. Test Node 20 or raise the minimum.

## Split on the next big edit

From the code audit on 2026-12-29. Not worth a change on its own: split when a large edit is due anyway, and add tests for the part that moves. Paths are the files as they are now.

| File | Lines then | Split out |
| --- | --- | --- |
| `apps/mcp-inspector/src/workers/tokenizer.worker.ts` | 966 | Lint rules and format detection (untested today), then tokenizer loading |
| `packages/core/src/analysis.ts` | 794 | `$ref` expansion, `allOf` joining, tool annotation hints |
| `apps/schema-diff/src/style.css` | 613 | Styles by panel |
| `apps/schema-diff/src/App.tsx` | 511 | One panel at a time into components |
| `apps/mcp-inspector/src/App.tsx` | 510 | One panel at a time into components |

## Out of scope today

From `PROBLEM_STATEMENT.md`: prompt-cache linting and token-cost tools, proxying live traffic, accounts or stored data, LLM judges, billing.

- The context budget planner was removed on 2026-12-28 because it added no real value.

## Questions to decide

- Which RAG, agent or testing problem have you seen yourself, and can it be checked without uploads or an LLM judge?
- Should `metadata` hold changes the engine does not understand, or should those be flagged for review?

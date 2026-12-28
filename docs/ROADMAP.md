# Roadmap

Last updated 2026-12-28. Remove items when they ship.

## Direction

MCP is the starting point. The plan is to solve problems across AI development, including RAG, agent development, testing and LLM work.

`PROBLEM_STATEMENT.md`, `PHILOSOPHY.md` and the landing page still describe MCP only, so their feature gate would reject ideas outside it.

Suggested way to widen (not yet decided): by problem rather than by audience.

| Problem | Today | Possible extension |
| --- | --- | --- |
| Share debugging data safely | `tools/call` payloads | RAG chunks, LLM request logs, agent traces |
| Catch changes that break an AI system | MCP tool definitions | OpenAI and Anthropic tool definitions, structured-output schemas |

## Open work

Suggested order. Nehal decides priority.

1. CI check that the publish folder contains both tools (see `DEPLOYMENT.md`).
2. Fix redaction accuracy (below).
3. Close the diff gaps listed in `DIFF_RULES.md`.
4. Match OpenAI-style tools by name.
5. Rewrite the problem statement, philosophy and landing page for the wider scope.

Smaller items:

- Lint covers only `apps/mcp-inspector`, which has one warning.
- A few Playwright smoke tests for the live pages.
- Minor package updates.

## Redaction accuracy

Observed on 2026-12-28 in `packages/core/src/redaction.ts`.

- **Over-redacts:** any key containing `token`, `secret` or `password` is masked, so `max_tokens` and `tokenizer` are lost. This hurts LLM request logs in particular.
- **Misses:** phone numbers and US social security numbers pass through unmasked.

## Out of scope today

From `PROBLEM_STATEMENT.md`: prompt-cache linting and token-cost tools, proxying live traffic, accounts or stored data, LLM judges, billing.

- The context budget planner was removed on 2026-12-28 because it added no real value.

## Questions to decide

- Which RAG, agent or testing problem have you seen yourself, and can it be checked without uploads or an LLM judge?
- Should a required input with a `default` stop blocking, as the problem statement says?
- Should `metadata` hold changes the engine does not understand, or should those be flagged for review?

# Roadmap

Last updated 2026-12-28. Remove items when they ship.

## Direction

Decided 2026-12-28: scope is set by problem, not by protocol (see `PROBLEM_STATEMENT.md`). MCP is the starting point.

| Problem | Today | Possible extension |
| --- | --- | --- |
| Share debugging data safely | Any JSON document | JSON Lines logs, redaction rules suited to RAG chunks and agent traces |
| Catch changes that break an AI system | MCP, OpenAI and Anthropic tool definitions | Structured-output schemas |

## Open work

Nothing is queued. Nehal decides what comes next.

## Out of scope today

From `PROBLEM_STATEMENT.md`: prompt-cache linting and token-cost tools, proxying live traffic, accounts or stored data, LLM judges, billing.

- The context budget planner was removed on 2026-12-28 because it added no real value.

## Questions to decide

- Which RAG, agent or testing problem have you seen yourself, and can it be checked without uploads or an LLM judge?
- Should `metadata` hold changes the engine does not understand, or should those be flagged for review?

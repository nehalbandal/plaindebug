# Roadmap

Last updated 2026-12-30. Remove items when they ship.

## Direction

Decided 2026-12-28: scope is set by problem, not by protocol (see `PROBLEM_STATEMENT.md`). MCP is the starting point.

| Problem | Today | Possible extension |
| --- | --- | --- |
| Share debugging data safely | JSON, JSON Lines and plain text logs, on the website and in the CLI | Redaction rules suited to RAG chunks and agent traces |
| Catch changes that break an AI system | MCP, OpenAI and Anthropic tool definitions | Structured-output schemas |

## Shipped, and still on trial

The problems are well evidenced; demand for small tools that solve them is not. So each item started small and has a reason to stop. All of these are in 0.4.0, on the website and in the CLI.

| Item | What it does | Drop or rethink it if |
| --- | --- | --- |
| **Provider warnings** | Warns when Anthropic or OpenAI is likely to refuse a tool ([the problem](problems/provider-refusals.md)). Never blocks | Users report that a warning is wrong and the rule cannot be fixed, or maintainers of affected projects show no interest |
| **Hidden characters and clearer description changes** | Flags invisible Unicode ([the problem](problems/hidden-characters.md)) and never blocks. Every change says why it matters, and the website marks the changed words of a description | Normal text such as emoji or right-to-left languages triggers it |
| **Broken tool lists** | Blocks a schema that gets the whole list refused, with a setting for the oldest MCP version. Warns when a list is only one page | Apps stop refusing such lists, or a block turns out to be wrong |
| **Clean logs and session files** | The Redactor at `/redact/` and the CLI command `redact`: JSON, JSON Lines and plain text, with the same label for the same value and a report of what was hidden | Nobody outside the project reports a missed or over-hidden value by the end of March 2027 |

Provider warnings do not call the real APIs. Before any of their rules may block a PR, confirm that rule against the provider, which needs an API key.

## Open work

Order proposed on 2026-12-29 after research into agent, MCP, RAG, LLM and data-sharing problems. Nehal decides what gets built.

| Order | Item | First version | Stop if |
| --- | --- | --- | --- |
| 1 | **Response-schema diff** for structured outputs | Recognise OpenAI's `response_format`, and add a "this is a response schema" switch. Today a plain response schema is judged as an input, so its verdicts are backwards | Nobody mentions it within three months |
| 2 | **Test saved tool calls against a changed schema** | Report how many saved calls no longer fit, and which field caused it | Build only if someone asks |

Small follow-ups:

- Count repeated identical tool calls in a session file, which the Redactor can now read.

### Waiting for an npm release

Merging to `master` deploys the website, but the CLI changes only when a new version is published. List here what is merged but not released, and anything the release notes must say.

Since 0.4.0:

- The description of `@plaindebug/cli` on npm mentions `redact`.
- Fixed: comparing a file that Windows PowerShell saved with `>` failed with "Invalid JSON". In the release PR, change the PowerShell note in the README: the workaround is then needed only to keep the saved list readable in GitHub's file comparison, which shows UTF-16 as binary.

## Split on the next big edit

From the code audit on 2026-12-29. Not worth a change on its own: split when a large edit is due anyway, and add tests for the part that moves. Paths are the files as they are now.

| File | Lines then | Split out |
| --- | --- | --- |
| `apps/mcp-inspector/src/workers/analysis.worker.ts` | 966 | Lint rules and format detection (barely tested today) |
| `packages/core/src/analysis.ts` | 794 | `$ref` expansion, `allOf` joining, tool annotation hints |
| `apps/schema-diff/src/style.css` | 613 | Styles by panel |
| `apps/schema-diff/src/App.tsx` | 511 | One panel at a time into components |
| `apps/mcp-inspector/src/App.tsx` | 510 | One panel at a time into components |

## Out of scope today

From `PROBLEM_STATEMENT.md`: prompt-cache linting and token-cost tools, proxying live traffic, accounts or stored data, LLM judges, billing.

Considered and rejected on 2026-12-29. Reopen one only with new evidence.

| Idea | Why not |
| --- | --- |
| Token and context waste analyzer | A listed non-goal, and close to the planner removed below. Exact counts for current Claude models need an API call |
| Agent config debugger (`AGENTS.md`, `CLAUDE.md`, `.mcp.json`) | [agnix](https://github.com/agent-sh/agnix) already covers linting. Finding conflicting rules needs judgement. Secrets in these files belong to the redactor |
| Trace and loop inspector as a headline feature | Repeated calls are often normal polling or retries, and "skipped verification" needs judgement |
| RAG index, chunk or retrieval diff | The problems are real, but there is no common export format and nobody was found asking for it |
| Comparing agent runs, output quality checks, tool poisoning detection | Runs vary naturally, or a verdict needs an LLM judge |
| Fetching tools from a live server in the website | MCP Inspector does it, and it would blur the privacy promise |

- The context budget planner was removed on 2026-12-28 because it added no real value.

## Questions to decide

- **Retired model check:** flag model IDs that a provider has shut down? Good evidence, but the provider changed rather than the code, and the table needs constant updating.
- **Agent config changes in PRs:** is a removed deny rule or a new hook a "breaking change", or a security check outside our scope?
- **Saved results:** should one saved tool result be checked against its own `outputSchema`?
- Which RAG, agent or testing problem have you seen yourself, and can it be checked without uploads or an LLM judge?
- Should `metadata` hold changes the engine does not understand, or should those be flagged for review?

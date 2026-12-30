# Roadmap

Last updated 2026-12-30. Remove items when they ship.

## Direction

Decided 2026-12-28: scope is set by problem, not by protocol (see `PROBLEM_STATEMENT.md`). MCP is the starting point.

| Problem | Today | Possible extension |
| --- | --- | --- |
| Share debugging data safely | JSON, JSON Lines and plain text logs, on the website and in the CLI | Redaction rules suited to RAG chunks and agent traces |
| Catch changes that break an AI system | MCP, OpenAI and Anthropic tool definitions | Structured-output schemas |

## Open work

Order proposed on 2026-12-29 after research into agent, MCP, RAG, LLM and data-sharing problems. Nehal decides what gets built. The problems are well evidenced; demand for small tools that solve them is not, so each item starts small and has a reason to stop.

| Order | Item | First version | Stop if |
| --- | --- | --- | --- |
| 1 | **Provider compatibility check**: warn when Anthropic or OpenAI is likely to refuse a tool ([the problem](problems/provider-refusals.md)) | Built for the website, CLI and PR report on 2026-12-30, as warnings only | Users report that a warning is wrong and the rule cannot be fixed, or maintainers of affected projects show no interest |
| 2 | **Hidden characters and clearer description changes** in the diff | Built on 2026-12-30: invisible Unicode is flagged on the website, CLI and PR report, as warnings only ([the problem](problems/hidden-characters.md)). Every change says why it matters, and the website marks the changed words of a description | Normal text such as emoji or right-to-left languages triggers it |
| 3 | **Clean session files and logs for sharing** | Built on 2026-12-30 for the website and the CLI (`redact`). On the website it is a tool of its own, the Redactor at `/redact/`: JSON Lines and plain text, with the same label for the same value (`[EMAIL_1]`) and a report of what was hidden | Nobody outside the project reports a missed or over-hidden value within three months |
| 4 | **Response-schema diff** for structured outputs | Recognise OpenAI's `response_format`, and add a "this is a response schema" switch. Today a plain response schema is judged as an input, so its verdicts are backwards | Nobody mentions it within three months |
| 5 | **Test saved tool calls against a changed schema** | Report how many saved calls no longer fit, and which field caused it | Build only if someone asks |

Item 1 ships without calling the real APIs. Before any of its rules may block a PR, confirm that rule against the provider, which needs an API key.

Small follow-ups:

- Count repeated identical tool calls in a session file, once item 3 can read them.

### Waiting for an npm release

Merging to `master` deploys the website, but the CLI changes only when a new version is published. List here what is merged but not released, and anything the release notes must say.

Since 0.3.0:

- Every change says why it matters: a new "Why it matters" column in the Markdown report, and a `why` field in the JSON report. A script that reads the Markdown table by column needs a look.
- Fixed: a breaking change to an input named `description` was reported as "Description changed" and passed the check. **It now fails the check.**
- Fixed: any edit to an input named `type` was reported as breaking.
- An input or output schema that does not say `type: "object"` at its top level is now breaking, because apps refuse the whole list. For outputs this applies only up to MCP 2025-11-25: `--mcp-version 2026-07-28` turns it off. **Checks that passed can now fail.**
- When the PR check template moves to 0.4, add an `MCP_VERSION` setting to it that is passed as `--mcp-version`. The option does not exist in 0.3, so it cannot be added earlier.
- A tool list that is only one page (`nextCursor`) gets a warning in the report, and `incompleteLists` in the JSON report.
- A new command, `plaindebug-diff redact <file>`, cleans a log, AI session file or JSON before it is shared. After the release, mention it on the payload redaction learn page and in `llms.txt`: the website goes live before the command exists on npm.
- Core also exports `explainChange`, `compareText`, `findIncompleteLists`, `cleanText` and `decodeText`.
- The user name in folder paths (`C:\\Users\\maya`, `/home/maya`) is now hidden with other personal data.
- Fixed: a path used as a name, such as `C:\\repos\\token-app\\a.md`, no longer hides its whole value.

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

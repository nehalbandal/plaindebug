# Roadmap

Last updated 2026-12-31. Remove items when they ship.

## Direction

Decided 2026-12-28: scope is set by problem, not by protocol (see `PROBLEM_STATEMENT.md`). MCP is the starting point.

| Problem | Today | Possible extension |
| --- | --- | --- |
| Share debugging data safely | JSON, JSON Lines, HAR files (browser network recordings) and plain text logs, on the website and in the CLI | Redaction rules suited to RAG chunks and agent traces |
| Catch changes that break an AI system | MCP, OpenAI and Anthropic tool definitions, and response schemas for structured outputs. One real example on the website | Testing many saved examples |

## Shipped, and still on trial

The problems are well evidenced; demand for small tools that solve them is not. So each item started small and has a reason to stop. Unless marked otherwise, these are in 0.4.0, on the website and in the CLI.

| Item | What it does | Drop or rethink it if |
| --- | --- | --- |
| **Provider warnings** | Warns when Anthropic or OpenAI is likely to refuse a tool ([the problem](problems/provider-refusals.md)). Never blocks | Users report that a warning is wrong and the rule cannot be fixed, or maintainers of affected projects show no interest |
| **Hidden characters and clearer description changes** | Flags invisible Unicode ([the problem](problems/hidden-characters.md)) and never blocks. Every change says why it matters, and the website marks the changed words of a description | Normal text such as emoji or right-to-left languages triggers it |
| **Broken tool lists** | Blocks a schema that gets the whole list refused, with a setting for the oldest MCP version. Warns when a list is only one page | Apps stop refusing such lists, or a block turns out to be wrong |
| **Response-schema diff** (0.5.0) | Judges the shape an AI must answer in by what the answer guarantees. Recognises OpenAI's `response_format` and `text.format` and Anthropic's `output_config.format`; for a plain schema you say what it is for | Nobody outside the project mentions it by the end of March 2027 |
| **Test one real example** (website only) | Checks one pasted tool call or AI answer against both versions, and lists the fields that do not fit or that the new version ignores | Nobody outside the project mentions it by the end of March 2027 |
| **Clean logs and session files** | The Redactor at `/redact/` and the CLI command `redact`: JSON, JSON Lines and plain text, with the same label for the same value and a report of what was hidden | Nobody outside the project reports a missed or over-hidden value by the end of March 2027 |
| **HAR files in the Redactor** (not in an npm release yet) | Hides login codes, session IDs, SAML data and form passwords, opens base64, and takes out content it cannot check ([the problem](problems/har-files.md)) | Nobody outside the project uses it or reports a problem by the end of March 2027 |

Provider warnings do not call the real APIs. Before any of their rules may block a PR, confirm that rule against the provider, which needs an API key.

## Open work

Order proposed on 2026-12-29 after research into agent, MCP, RAG, LLM and data-sharing problems. HAR support (now shipped) and shortening long values were added on 2026-12-31. Nehal decides what gets built.

| Order | Item | First version | Stop if |
| --- | --- | --- | --- |
| 1 | **Shorten long values** in the Redactor and the `redact` command | Off by default. Cuts long texts and leaves a note such as `[3,200 characters cut]`. In 12 of our own session files, cutting texts over 2,000 characters would remove about 56% of the size | It hides the part that shows the bug too often, or nobody uses it within three months |
| 2 | **Test many saved tool calls against a changed schema** | Report how many saved calls no longer fit, and which field caused it | Build only if someone asks |

HAR files are not specific to AI, but they record AI and MCP web traffic, so they count as debugging data to clean. This does not open the door to viewers or converters for other file types.

### Waiting for an npm release

Merging to `master` deploys the website, but the CLI changes only when a new version is published. List here what is merged but not released, and anything the release notes must say.

Since 0.5.0:

- `checkExample` in `@plaindebug/core`, which the website uses. The CLI does not use it, so it is no reason for a release.
- Fixed in `redact`: a password, key or token in a sentence, such as "password is test@1234", was not hidden. A password that is an ordinary word is still missed.
- Fixed in `redact`: a file with tens of thousands of spaces, line breaks or dashes in a row could take seconds to minutes. The same goes for the reports of `plaindebug-diff`.
- Changed in reports: removing a required property is listed once, as "Property removed". The extra "No longer required" or "No longer guaranteed" entry is gone. No verdict changes, but the counts in a report can be lower.
- New in `redact`: HAR files. This makes the next release 0.6.0.
- Changed in `redact`: login codes and session IDs in web addresses, such as `?code=`, are hidden in every kind of file.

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

Considered and rejected on 2026-12-31, from research into browser tools for software engineers. The same rule applies.

| Idea | Why not |
| --- | --- |
| A general toolbox for software engineers | Shares no users or code with our two problems, and no user was found asking us for it |
| Parquet, CSV and SQLite viewer | Neither problem, and free viewers that keep files local exist |
| SQL converter, YAML checker, certificate decoder, diagram editor | Neither problem |
| OpenAPI and Protobuf diff | Mature tools exist, and it is not specific to AI |
| `pcap` network captures | A large binary format, far from our users |
| SARIF (scan report) viewer | Neither problem |
| MCP tool lockfile | [mcpseal](https://pypi.org/project/mcpseal/) and others do it, and Schema Diff already compares two snapshots |
| Lookalike letters in tool text | Needs judgement, so normal text in other alphabets would trigger it |
| Hidden text scanner for `AGENTS.md` and `CLAUDE.md` | The threat is real, but [ghostrules](https://socket.dev/pypi/package/ghostrules) and [skillsaw](https://github.com/stbenjam/skillsaw/wiki) cover it |
| Shrinking logs to save tokens | A listed non-goal |
| Ads, a paid licence or a team plan | No proven users yet |

Considered and rejected on 2026-12-31, from research into AI utilities for the website.

| Idea | Why not |
| --- | --- |
| Token calculator for tool lists | A listed non-goal. Claude Code now [loads tool definitions on demand](https://code.claude.com/docs/en/agent-sdk/tool-search), and exact counts depend on the model |
| Prompt and context deduplicator | Saving tokens is a non-goal. The Redactor already hides the secrets |
| Finding conflicting instructions | [whichrules](https://github.com/z35068037/whichrules) and agnix cover the simple cases. The rest needs judgement |
| Collapsing retry loops in a session | None of the 896 tool calls in 12 of our own sessions repeated the call right before it, and about 4% repeated any earlier call |
| Generating made-up payloads for a schema | Invented data proves little. Test a real example instead |

- The context budget planner was removed on 2026-12-28 because it added no real value.

## Questions to decide

- **Retired model check:** flag model IDs that a provider has shut down? Good evidence, but the provider changed rather than the code, and the table needs constant updating.
- **Agent config changes in PRs:** is a removed deny rule or a new hook a "breaking change", or a security check outside our scope?
- **Saved results:** should one saved tool result be checked against its own `outputSchema`?
- Which RAG, agent or testing problem have you seen yourself, and can it be checked without uploads or an LLM judge?
- Should `metadata` hold changes the engine does not understand, or should those be flagged for review?

# Why We Are Building This (PlainDebug)

## 1. The Big Idea
People building with AI (MCP servers, tool-calling apps, agents, RAG pipelines) keep hitting two quiet mistakes that break things or create risk:
1. **Silent breaking changes:** Someone updates something the AI system depends on (renames a field, adds a required input, or changes what a tool returns), and it starts failing in production.
2. **Risky copy-paste debugging:** When something fails, engineers paste the raw data into Slack, GitHub issues, or chat tools to ask for help—accidentally leaking passwords, tokens, or private customer details.

We solve **only** those two problems with a tiny, zero-login toolkit:
- A **website** to compare two snapshots side-by-side and scrub private data before sharing.
- A **command line tool** that does both in a terminal.
- An **automatic PR check** that flags breaking changes before code is merged.

## 2. The 2 Problems We Solve
- **P1 — Catch changes that break an AI system:** Removed tools, renamed parameters, newly required inputs without defaults, narrowed allowed values, and broken output shapes, caught *before* they reach production.
- **P2 — Share debugging data safely:** Automatically hiding API keys, emails, tokens, and sensitive fields so developers can safely share bug reports and reproductions.

Each problem is explained in plain language in [`problems/`](problems/README.md).

A problem belongs here if it is one of these two, whatever kind of AI system it comes from.

## 3. What Works Today
MCP was the starting point and is still the best-covered case.

| Problem | Works today | Not built yet |
| --- | --- | --- |
| P1 | Tool definitions in MCP, OpenAI and Anthropic formats, and response schemas (structured outputs). Says why each change matters, and marks the changed words of a description. Flags a schema that makes apps refuse the whole tool list. Also warns when Anthropic or OpenAI is likely to refuse a tool, when text has hidden characters, and when a list is only one page. On the website, tests one real tool call or answer against both versions | Testing many saved tool calls at once |
| P2 | On the website and in the CLI: any JSON, JSON Lines (AI session files), HAR files (browser recordings) and plain text logs | Redaction rules suited to RAG chunks and agent traces |

Public pages claim only what is in the "Works today" column.

## 4. What We Will NOT Do (Non-Goals)
- **No prompt-cache linting or token-cost tools:** Use TokenTrimmer or similar tools for that.
- **No live traffic middleman:** We never sit between a company and its live customers or API keys.
- **No cloud login or stored data:** Everything runs in the user's browser or locally in CI on snapshot files.
- **No "AI judge" grading descriptions or answers:** We only check clear, repeatable rules—not writing style or output quality.
- **No billing or team accounts yet:** We prove people actually rely on these two utilities first.

## 5. Alarm Levels (For Breaking Changes Only)
- **Stop (Red — Blocks the change):** Breaks existing callers or readers (e.g., deleted tool, renamed field, new required input with no default, removed allowed value, or changed output structure).
- **Heads-Up (Yellow — Friendly note):** Might cause surprises without crashing right away (e.g., loosening strict input rules so the AI can guess extra fields, or minor schema additions).

The exact rules are in [`DIFF_RULES.md`](DIFF_RULES.md).

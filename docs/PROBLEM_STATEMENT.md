# Why We Are Building This (`agent-devtools`)

## 1. The Big Idea
When teams connect AI helpers to their software using MCP, two quiet mistakes break things or create risk:
1. **Silent contract breaks:** Someone updates a tool's rules (renames a field, adds a required input, or changes what the tool returns), and the AI silently starts failing in production.
2. **Risky copy-paste debugging:** When a tool call fails, engineers paste the raw data into Slack, GitHub issues, or chat tools to ask for help—accidentally leaking passwords, tokens, or private customer details.

We solve **only** those two problems with a tiny, zero-login toolkit:
- A **website** to compare two snapshots side-by-side and scrub private data before sharing.
- An **automatic PR check** that flags breaking contract changes before code is merged.

## 2. The 2 Problems We Solve
- **P1 — Breaking contract diffs:** Catching removed tools, renamed parameters, newly required inputs without defaults, narrowed allowed values, and broken output shapes *before* they reach production.
- **P2 — Safe payload redaction:** Automatically hiding API keys, emails, tokens, and sensitive fields inside pasted `tools/call` payloads so developers can safely share bug reports and reproductions.

## 3. What We Will NOT Do (Non-Goals)
- **No prompt-cache linting or token-cost proxies:** Use TokenTrimmer or similar tools for that.
- **No live traffic middleman:** We never sit between a company and its live customers or API keys.
- **No cloud login or stored data:** Everything runs in the user's browser or locally in CI on snapshot files.
- **No "AI judge" grading descriptions:** We only check clear, repeatable contract rules—not writing style.
- **No billing or team accounts yet:** We prove people actually rely on these two utilities first.

## 4. Alarm Levels (For Contract Diffs Only)
- **Stop (Red — Blocks the change):** Guaranteed to break existing callers (e.g., deleted tool, renamed field, new required input with no default, removed allowed value, or changed output structure).
- **Heads-Up (Yellow — Friendly note):** Might cause surprises without crashing right away (e.g., loosening strict input rules so the AI can guess extra fields, or minor schema additions).


# @plaindebug/cli

Catch changes to your AI tool definitions that would break callers, such as a removed tool or a newly required input. Works on MCP, OpenAI and Anthropic formats. It can also [hide secrets in logs and AI session files](#clean-a-log-or-session-file) before you share them. It runs locally: no uploads, no account.

## Use

```sh
npx @plaindebug/cli baseline.json candidate.json
```

Or install it, which adds the `plaindebug-diff` command:

```sh
npm install --save-dev @plaindebug/cli
```

```sh
# Compare against the version on your main branch; '-' reads stdin
git show origin/main:mcp/tools.json | npx plaindebug-diff - mcp/tools.json

# JSON report
npx plaindebug-diff --format json baseline.json candidate.json

# Report without failing on breaking changes
npx plaindebug-diff --fail-on none baseline.json candidate.json

# Write the report to a file
npx plaindebug-diff --out reports/contract-diff.md baseline.json candidate.json
```

## What the report says

Changes are listed with the breaking ones first. Each has one sentence on why it matters, in the "Why it matters" column or, with `--format json`, in the `why` field. To see which words of a description changed, paste both files into [Schema Diff](https://plaindebug.com/schema-diff/).

## Response schemas

A response schema says in what shape an AI must answer. Code reads that answer, so other changes break it: letting a field be empty is fine for an input, but not here.

A request with OpenAI's `response_format` or `text.format`, or Anthropic's `output_config.format`, is recognised by itself. For two plain JSON Schemas, such as those from Pydantic or Zod, say so:

```sh
npx plaindebug-diff --response-schema old-schema.json new-schema.json
```

If the CLI does not recognise a format, such as Gemini's, it still compares the files but warns that the verdicts can be wrong: on stderr, above the changes, and as `isUnrecognized` with `--format json`. This never changes the exit code.

## Schemas that get the whole list refused

MCP apps can refuse every tool when one `inputSchema` or `outputSchema` does not say `type: "object"` at its top level. A change that introduces this is breaking. MCP 2026-07-28 allows it for outputs. If all apps that use your tools support that version, say so:

```sh
npx plaindebug-diff --mcp-version 2026-07-28 baseline.json candidate.json
```

The default, `2025-11-25`, also covers older versions. Some servers adapt their list for older apps, so save it the way those apps see it. MCP Inspector does that by default.

## Incomplete tool lists

An MCP server can send its tools in pages. If a file has a `nextCursor`, it holds only one page, and the report says so above the changes (`incompleteLists` with `--format json`). Save every page into one list and compare again. This never changes the exit code.

## Hidden characters

Text in a tool list can contain characters that people can't see but an AI can read. The report says where they are in the candidate file and marks new ones. Ordinary emoji and languages that need such characters are not flagged. This never changes the exit code. [Read more](https://github.com/nehalbandal/plaindebug/blob/master/docs/problems/hidden-characters.md).

## Provider warnings

A tool can be valid MCP and still be refused by the AI provider, sometimes together with every other tool in the request. The report warns when Anthropic or OpenAI is likely to refuse a tool in the candidate file, and links to the evidence. The rules come from official docs and published error reports, not from calling the providers, so warnings never change the exit code. [Read more](https://github.com/nehalbandal/plaindebug/blob/master/docs/problems/provider-refusals.md).

## Clean a log or session file

`redact` hides secrets and personal data, so that you can share the file:

```sh
npx plaindebug-diff redact session.jsonl --out session.cleaned.jsonl

# From another command; prints the cleaned text
docker logs my-app 2>&1 | npx plaindebug-diff redact -

# Hide only secrets, and keep personal data such as emails
npx plaindebug-diff redact --secrets-only server.log
```

- It reads JSON, JSON Lines (one record per line, as AI session files use), HAR files (browser recordings) and plain text logs.
- In a HAR file it also hides login codes, session IDs and SAML data, opens base64 answers, and takes out pictures and other content it cannot check. [Why this matters](https://github.com/nehalbandal/plaindebug/blob/master/docs/problems/har-files.md).
- The same value always gets the same label, such as `[EMAIL_1]`, so a reader can still follow what happened.
- Your file is not changed. The cleaned text goes to stdout, or to the `--out` file. A report of what was hidden, and on which lines, goes to stderr.
- In Windows PowerShell, use `--out` rather than `>`, which can damage letters such as `é`.

**Read the result before you share it.** It can miss secrets, above all in plain text, and it does not hide street addresses or names outside folder paths. The [Redactor](https://plaindebug.com/redact/) does the same in the browser.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | No breaking changes, or `--fail-on none` was selected. For `redact`: the text was cleaned, whether or not anything was hidden |
| `1` | Breaking changes found |
| `2` | Usage error, unreadable input/output, or invalid JSON |

## GitHub Actions

```yaml
on: pull_request

jobs:
  contract:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - name: Check tool definitions
        shell: bash
        run: |
          git show "origin/${{ github.base_ref }}:mcp/tools.json" |
            npx --yes @plaindebug/cli@0.5 - mcp/tools.json
```

Replace `mcp/tools.json` with the path to your snapshot. It must already exist on the base branch.

MIT licensed.

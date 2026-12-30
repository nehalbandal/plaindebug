# @plaindebug/cli

Catch changes to your AI tool definitions that would break callers, such as a removed tool or a newly required input. Works on MCP, OpenAI and Anthropic formats. It runs locally: no uploads, no account.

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

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | No breaking changes, or `--fail-on none` was selected |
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
            npx --yes @plaindebug/cli@0.3 - mcp/tools.json
```

Replace `mcp/tools.json` with the path to your snapshot. It must already exist on the base branch.

MIT licensed.

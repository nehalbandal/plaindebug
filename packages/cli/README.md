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
            npx --yes @plaindebug/cli@0.1.2 - mcp/tools.json
```

Replace `mcp/tools.json` with the path to your snapshot. It must already exist on the base branch.

MIT licensed.

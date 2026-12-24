# `agent-devtools-diff`

Compare two MCP `tools/list` JSON snapshots locally. Build the workspace CLI first:

```sh
npm ci
npm run build:core
npm run build:cli
```

Run the built CLI with Node:

```sh
# File to file
node packages/cli/dist/index.js baseline.json candidate.json

# Read the baseline from git; '-' reads stdin
git show origin/main:mcp/tools.json |
  node packages/cli/dist/index.js - mcp/tools.json

# JSON report (redacted before output)
node packages/cli/dist/index.js --format json baseline.json candidate.json

# Report without failing on breaking changes
node packages/cli/dist/index.js --fail-on none baseline.json candidate.json

# Write the report, creating parent directories as needed
node packages/cli/dist/index.js --out reports/contract-diff.md baseline.json candidate.json
```

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | No blocking breaking changes, or `--fail-on none` was selected |
| `1` | Breaking changes found with the default `--fail-on breaking` |
| `2` | Usage error, unreadable input/output, or invalid JSON |

## GitHub Actions

Add these steps to an existing workflow after checking out the repository with enough history for the base snapshot:

```yaml
- uses: actions/setup-node@v4
  with:
    node-version: 22
- run: npm ci && npm run build:core && npm run build:cli
- name: Check MCP contract
  run: |
    git show "origin/${{ github.base_ref }}:mcp/tools.json" |
      node packages/cli/dist/index.js --out mcp-contract-diff.md - mcp/tools.json
```

Replace `mcp/tools.json` with the path to your snapshots. The CLI itself is zero-network and reads only local files or stdin; it runs entirely on the machine or CI runner where it is invoked.

# PlainDebug

Local-first tools for AI developers: catch changes to tools and AI response schemas that break your app, and strip secrets from debugging data before you share it. No uploads, no account.

Tool definitions can be in MCP, OpenAI or Anthropic format. Redaction works on JSON, AI session files (JSON Lines), HAR files (browser recordings) and plain text logs.

![A pull request check log showing that the echo tool was removed, a breaking change](docs/images/breaking-change-log.png)

## Quick start

Compare two snapshots of your tool definitions:

```sh
npx @plaindebug/cli baseline.json candidate.json
```

It exits `1` when a change would break callers, such as a removed tool or a newly required input. The report says why each change matters.

The report also warns when Anthropic or OpenAI is likely to refuse one of your tools, even though it is valid MCP. It points out [characters that people can't see but an AI can read](docs/problems/hidden-characters.md) too. These warnings never change the exit code. [Why tools are refused](docs/problems/provider-refusals.md).

### 1. Save your tool list

For an MCP server, the official [MCP Inspector](https://github.com/modelcontextprotocol/inspector) can write it to a file. Replace `node server.js` with the command that starts your server:

```sh
mkdir -p mcp
npx @modelcontextprotocol/inspector --cli node server.js --method tools/list > mcp/tools.json
```

For a server reached by URL:

```sh
npx @modelcontextprotocol/inspector --cli https://example.com/mcp --transport http --method tools/list > mcp/tools.json
```

In Windows PowerShell, `>` can save a format (UTF-16) that GitHub does not show line by line in a pull request. To avoid that, create the `mcp` folder, then wrap the command: `cmd /c "npx ... > mcp/tools.json"`.

Commit `mcp/tools.json` to your main branch.

### 2. Check every pull request

Copy [`mcp-contract-gate.yml`](./.github/workflows/mcp-contract-gate.yml) into your repository's `.github/workflows/` folder. When you change your tools, save the list again and commit it with your change. The check fails if the change is breaking, or if the saved list is missing.

To also catch a list that nobody saved again, set `SERVER` in the workflow to the command that starts your server. The check then asks the server for its tools and fails if the saved list differs. The comments in the file say what else to adjust.

A change that introduces a schema without `type: "object"` at its top level fails the check, because apps can refuse the whole tool list. MCP 2026-07-28 allows it for outputs: if every app that uses your tools supports that version, set `MCP_VERSION` in the workflow, or pass `--mcp-version 2026-07-28` in a terminal.

![A pull request with the failed contract check](docs/images/pull-request-failed-check.png)

A failed check does not block merging by itself. To block it, add `contract-diff` as a required status check in your branch protection rules. The workflow only runs when the files in its `paths` filter change, so remove that filter first; otherwise other pull requests wait on a check that never runs.

## Clean a log before you share it

```sh
npx @plaindebug/cli redact session.jsonl --out session.cleaned.jsonl
```

It hides secrets and personal data, and says what it hid and on which lines. It can miss some, so read the result first. [More about `redact`](packages/cli/README.md#clean-a-log-or-session-file). In the browser, use the [Redactor](https://plaindebug.com/redact/).

## What's here

| Use it as | Where |
| --- | --- |
| Website: schema diff | [`apps/schema-diff`](./apps/schema-diff) |
| Website: payload inspector | [`apps/mcp-inspector`](./apps/mcp-inspector) |
| Website: redactor for logs and session files | [`apps/redactor`](./apps/redactor) |
| Command line | [`packages/cli`](./packages/cli) |
| GitHub Actions PR check | [`mcp-contract-gate.yml`](./.github/workflows/mcp-contract-gate.yml) |

The landing page is in [`apps/web`](./apps/web).

### Why there are two npm packages

- **[`@plaindebug/cli`](https://www.npmjs.com/package/@plaindebug/cli)** is the one to use in a terminal or CI. It reads your files, prints the report and sets the exit code.
- **[`@plaindebug/core`](https://www.npmjs.com/package/@plaindebug/core)** is the engine: every comparison, warning and redaction rule. Use it directly only to build these checks into your own code.

The website runs in a browser, where the CLI cannot, so both use core. That way they give the same answers, and a rule is fixed in one place. Installing the CLI also installs core, and both always have the same version.

## Local development

From the repository root:

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. The tools are at `/schema-diff/`, `/mcp-inspector/` and `/redact/`.

```bash
npm test
npm run typecheck
npm run build:all
```

## Deployment

For a Cloudflare Workers Git deployment, set the project root to the repository root, the build command to `npm run build:all`, and the deploy command to:

```bash
npx wrangler deploy --config ./wrangler.jsonc
```

This publishes `./dist`, which holds the landing page and all three tools. Do not publish `apps/web/dist`, which holds only the landing page.

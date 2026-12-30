# Provider refusals

**A developer's tools can follow the official standard and still be refused by the AI company. We warn them before their users find out.**

## The setup

An AI such as Claude can't send an email or look up an order on its own. Developers give it **tools** for that, described in a **tool list**, a bit like a menu:

> **send_email:** sends an email. Needs an address and a message.

The app sends this menu to the AI company (the **provider**, such as Anthropic or OpenAI) along with the user's question.

## The problem

There is a shared standard for writing these menus, called MCP. Each provider also has its own extra rules, and some are stricter than the standard. It is like packing a suitcase that meets the general travel rules, then finding out at the gate that your airline has a smaller size limit.

- **One bad tool can break everything.** The provider may reject the whole menu, so the AI stops answering even if nobody wanted that tool.
- **Developers find out late**, often from their users.
- **The error can be hard to understand.** It may not say which tool is at fault, and some apps show no error at all.

**A real case:** an update to one of the tools in GitHub's own MCP server said, roughly, "give me either this or that". The standard allows it, but Anthropic does not accept it at the top of a tool's description, so [Claude users got errors](https://github.com/github/github-mcp-server/issues/3126).

## What PlainDebug does

It works like the size checker you use before going to the airport. When you compare two tool lists, it also checks the new one against five known provider rules, on your own computer. For each problem it says which tool, who is likely to refuse it, how to fix it, where the evidence is, and whether the rule is in the official docs or known only from error reports.

| What it looks for | Who is likely to refuse it | How sure we are |
| --- | --- | --- |
| An "either/or" rule (`oneOf`, `anyOf`, `allOf`) at the top level of a tool's inputs | Anthropic, OpenAI | High for Anthropic: error messages in many recent bug reports, and a published test. Medium for OpenAI: the same kinds of evidence, but its docs suggest that this depends on which API and settings are used |
| Tool name over 128 characters, or with characters other than letters, digits, `_` and `-` | Anthropic, OpenAI | High: in both companies' official docs. Some apps replace dots for you |
| Input field name over 64 characters or with unusual characters, at the top level only | Anthropic | High: error messages in several bug reports, and a published test |
| More than 128 tools | OpenAI | High for the older Chat Completions API: OpenAI's own spec, and a published test. The spec gives no limit for the newer Responses API |
| Two tools with the same name | Anthropic | Medium: a published test only |

It appears on the website's Schema Diff page, in the command line tool and in the pull request report.

## What it does not do

- **It does not guarantee acceptance.** Providers have other rules, and can change them.
- **It never fails the check.** We have not tested these rules against the real services, and a wrong block would stop someone's work.

## Evidence

- One developer sent 21,812 public tool lists to the real services: Anthropic refused 2.1% and OpenAI 2.7% ([write-up](https://dev.to/sultan57git/your-mcp-servers-tool-list-can-be-refused-before-the-model-sees-it-the-rules-three-ai-apis-1e2l)). It is a single article that nobody has reviewed.
- We checked 397 tool lists from public GitHub repos on 2026-12-29, and 23 (6%) break at least one of the five rules. Files on GitHub are not a random sample of live servers.

## Changing the rules

The rules are in `packages/core/src/providers.ts`. Each needs a source and the date it was last read.

- **Keeping them current:** the rules were last compared with [Anthropic's docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools) and [OpenAI's API spec](https://github.com/openai/openai-openapi) on 2026-12-30. That found one false alarm: we also flagged field names inside nested objects, which [Anthropic accepts](https://github.com/aws-solutions-library-samples/accelerated-intelligent-document-processing-on-aws/issues/709).
- **Shorter name limit:** OpenAI's Chat Completions API documents 64 characters for tool names, not 128. We don't warn between the two, because its Responses API allows 128.
- **Left out on purpose:** arrays without `items` (OpenAI) and old tuple-style `items` (Anthropic). Both are reported online, but the published test suggests the services accept them. In our sample they would have flagged 15 lists, probably wrongly.
- **Before a rule may block a pull request,** confirm it against the real service.

### When the weekly check fails

Every Monday, GitHub runs `npm run check:provider-docs`. It reads Anthropic's docs and OpenAI's API spec, and fails if a tool name or tool count limit we rely on has changed. It cannot check the rules known only from error reports, because no official page states them.

- **`CHANGED`:** read the page. Update the rule in `packages/core/src/providers.ts`, its `checked` date and this document, then the expected value in `scripts/check-provider-docs.mjs`.
- **`MISSING`:** the page was probably reworded. Find the text again and update how the script reads it.
- **`Could not load`:** run it again later. If it keeps failing, the page has moved.

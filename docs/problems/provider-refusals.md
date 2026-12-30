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

It works like the size checker you use before going to the airport. When you compare two tool lists, it also checks the new one against five known provider rules, on your own computer. For each problem it says which tool, who is likely to refuse it, how to fix it, and where the evidence is.

| What it looks for | Who is likely to refuse it | How sure we are |
| --- | --- | --- |
| An "either/or" rule (`oneOf`, `anyOf`, `allOf`) at the top level of a tool's inputs | Anthropic, OpenAI | High: error messages in many bug reports, and a published test |
| Tool name with characters other than letters, digits, `_` and `-` | Anthropic, OpenAI | High: official docs, and a published test. Some apps replace dots for you |
| Input field name over 64 characters or with unusual characters | Anthropic | Medium: a bug report, and a published test |
| More than 128 tools | OpenAI | Medium: a published test only |
| Two tools with the same name | Anthropic | Medium: a published test only |

It appears in the command line tool and the pull request report. The website does not show it yet.

## What it does not do

- **It does not guarantee acceptance.** Providers have other rules, and can change them.
- **It never fails the check.** We have not tested these rules against the real services, and a wrong block would stop someone's work.

## Evidence

- One developer sent 21,812 public tool lists to the real services: Anthropic refused 2.1% and OpenAI 2.7% ([write-up](https://dev.to/sultan57git/your-mcp-servers-tool-list-can-be-refused-before-the-model-sees-it-the-rules-three-ai-apis-1e2l)). It is a single article that nobody has reviewed.
- We checked 397 tool lists from public GitHub repos on 2026-12-29, and 24 (6%) break at least one of the five rules. Files on GitHub are not a random sample of live servers.

## Changing the rules

The rules are in `packages/core/src/providers.ts`. Each needs a source and the date it was last read.

- **Left out on purpose:** arrays without `items` (OpenAI) and old tuple-style `items` (Anthropic). Both are reported online, but the published test suggests the services accept them. In our sample they would have flagged 15 lists, probably wrongly.
- **Before a rule may block a pull request,** confirm it against the real service.

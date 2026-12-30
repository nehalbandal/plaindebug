# Unsafe sharing

**Debugging data often contains passwords and private details, and people paste it into chats and public issues. We remove what we can recognise first.**

## The setup

When something breaks, a developer copies the data involved and asks for help, in Slack, a GitHub issue or an AI chat. That data is a recording of what really happened.

## The problem

A real recording contains real things: access keys (passwords for programs), customer emails, cookies and phone numbers. They are easy to miss in hundreds of lines.

- **You can't take it back.** Deleting the message does not help if someone, or a program, has already copied it.
- **Keys turn up in unexpected places**, such as an error message that repeats the key it rejected.
- **Hiding too much is a problem too.** If every number is blanked out, nobody can help with the bug.

**A real case:** a developer exported an AI session, pushed it to GitHub, and noticed only afterwards that it [contained a password](https://github.com/anomalyco/opencode/issues/62782).

## What PlainDebug does

It replaces what it recognises with `[REDACTED]`:

- values with a telling name, such as `password` or `api_key`
- keys in the known formats of common services, such as GitHub, Slack and Stripe
- if you want, personal details such as emails, phone numbers and IP addresses

It runs in your browser, so the data is never uploaded.

## What it does not do

- **It can't promise that nothing is left.** It misses names, street addresses, and keys that look like ordinary text. Read the result before you share it.
- **It reads one JSON document at a time.** Whole log files and AI session files are not supported yet; they are on the [roadmap](../ROADMAP.md).
- **It can't undo a leak.** If a key has already been shared, replace it.

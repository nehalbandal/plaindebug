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

It replaces what it recognises with a label, such as `[EMAIL_1]`:

- values with a telling name, such as `password` or `api_key`, also in a sentence such as "password is test@1234"
- login codes and session IDs in web addresses, such as `?code=…`
- keys in the known formats of common services, such as GitHub, Slack and Stripe
- personal details such as emails, phone numbers, IP addresses, and the user name in a folder path such as `C:\Users\maya`

The same value always gets the same label. So a reader can see that two lines are about the same person, without learning who it is.

It reads one JSON document, a session file with one record per line (JSON Lines), a browser recording ([HAR file](har-files.md)), or a plain text log. It says what kind of thing was hidden and on which lines, so you know where to look. Schema Diff and its reports use `[REDACTED]` instead of numbered labels.

It runs in your browser, or in your terminal with `npx @plaindebug/cli redact <file>`, so the data is never uploaded.

## What it does not do

- **It can't promise that nothing is left.** It misses names outside folder paths, street addresses, and keys that look like ordinary text. Read the result before you share it.
- **It finds less in plain text than in JSON.** In plain text it may miss a secret whose name is on another line.
- **It can't undo a leak.** If a key has already been shared, replace it.

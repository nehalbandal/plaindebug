# Redactor

Hides secrets and personal data in logs, AI session files and JSON, so that they can be shared. Runs in the browser, with no uploads. Served at `/redact/`.

## Features

- Reads one JSON document, JSON Lines (one record per line, as AI session files use) and plain text logs. Paste the text, or open a file of up to 50 MB or drop it anywhere on the page. UTF-16 files, which PowerShell saves, work too.
- Gives the same value the same label everywhere, such as `[EMAIL_1]`, so a reader can still follow what happened.
- Reports what kind of value was hidden and on which lines, never the value itself.
- Copies or downloads the result. Every JSON line stays valid, and a line with nothing to hide stays exactly as it was.
- Can leave personal data readable and hide only secrets.

Text over about 1 MB is cleaned without showing it in the editor. Cleaning runs in a Web Worker and takes about a second per MB.

The rules are in `packages/core` (`cleanText`), shared with the other tools. They are pattern-based and can miss secrets: read the result before sharing it. [Why this matters](../../docs/problems/unsafe-sharing.md).

## Development

From the monorepo root, `npm run dev`, then open `http://localhost:5173/redact/`. Tests: `npm --workspace=apps/redactor test`.

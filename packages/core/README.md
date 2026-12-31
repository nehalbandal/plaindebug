# @plaindebug/core

The engine behind [PlainDebug](https://plaindebug.com): find breaking changes in AI tool definitions (MCP, OpenAI and Anthropic formats) and redact secrets from JSON. It runs locally and makes no network requests.

To check files from a terminal or CI, use [`@plaindebug/cli`](https://www.npmjs.com/package/@plaindebug/cli).

```js
import { diffJson, explainChange, formatMarkdownSummary, redactJson } from '@plaindebug/core';

const changes = diffJson(baseline, candidate);
console.log(formatMarkdownSummary(changes, { redactionCount: 0 }));
for (const change of changes) console.log(change.title, explainChange(change));

const { value, count } = redactJson(payload);
```

`diffJson(before, after, { responseSchema: true })` judges two plain JSON Schemas as the shape an AI must answer in. A request with OpenAI's `response_format` is recognised without it.

`cleanText(text)` hides secrets in JSON, JSON Lines, a HAR file or a plain text log. The same value always gets the same label, such as `[EMAIL_1]`. `decodeText(bytes)` reads a UTF-8 or UTF-16 file for it, and gives `undefined` for a file that is not text.

`compareText(before, after)` compares two descriptions word by word.

Redaction is pattern-based and can miss secrets. Read the output before you share it.

MIT licensed.

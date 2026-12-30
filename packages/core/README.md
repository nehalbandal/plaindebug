# @plaindebug/core

The engine behind [PlainDebug](https://plaindebug.com): find breaking changes in AI tool definitions (MCP, OpenAI and Anthropic formats) and redact secrets from JSON. It runs locally and makes no network requests.

To check files from a terminal or CI, use [`@plaindebug/cli`](https://www.npmjs.com/package/@plaindebug/cli).

```js
import { diffJson, formatMarkdownSummary, redactJson } from '@plaindebug/core';

const changes = diffJson(baseline, candidate);
console.log(formatMarkdownSummary(changes, { redactionCount: 0 }));

const { value, count } = redactJson(payload);
```

Redaction is pattern-based and can miss secrets. Read the output before you share it.

MIT licensed.

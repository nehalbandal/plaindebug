# Diff rules

How `packages/core/src/analysis.ts` classifies a change, and why. The website, CLI and PR check all use it. Tests are in `packages/core/tests/analysis.test.mjs`.

## Categories

| Category | Meaning | Blocks the PR check | Level in `PROBLEM_STATEMENT.md` |
| --- | --- | --- | --- |
| `breaking` | Existing callers or readers can fail | Yes | Stop (red) |
| `additive` | Allows or offers more | No | Heads-up (yellow) |
| `metadata` | Descriptions and anything the rules do not interpret | No | Not covered |

`metadata` does not mean safe. It also holds changes the engine does not understand yet (see Known gaps).

## The principle

Inputs and outputs break in opposite directions.

- An **input** breaks callers when it accepts less.
- An **output** (`outputSchema`, or a response schema) breaks readers when it guarantees less.

A new rule must be decided for both directions.

## Rules

| Change | Input | Output |
| --- | --- | --- |
| Tool removed | breaking | breaking |
| Tool added | additive | additive |
| Property removed | breaking | breaking |
| Optional property added | additive | additive, unless the next row applies |
| Property added where the old schema has `additionalProperties: false` | as the other rows say | breaking |
| Required property added | breaking | additive, unless the row above applies |
| Required property added with a `default` | additive | additive |
| Existing property becomes required | breaking | additive |
| Property with a `default` becomes required | additive | additive |
| `default` removed from a required property | breaking | not interpreted |
| Property no longer required (not listed when the property itself is removed) | additive | breaking |
| Type narrowed (`number` to `integer`) | breaking | additive |
| Type widened (`integer` to `number`) | additive | breaking |
| `enum` value removed | breaking | additive |
| `enum` value added | additive | additive |
| `enum` added where there was none | breaking | additive |
| `enum` removed entirely | additive | additive |
| `additionalProperties` becomes `false` | breaking | not interpreted |
| `additionalProperties: false` lifted | additive | not interpreted |
| `additionalProperties` becomes a schema | breaking | not interpreted |
| `additionalProperties` schema lifted | additive | not interpreted |
| Limit or `pattern` added, or limit tightened | breaking | additive |
| Limit or `pattern` removed, or limit loosened | additive | additive |
| `type` added to an untyped schema | breaking | additive |
| `type` removed | additive | breaking |
| `format` swapped for another | breaking, unless it only widens (`uri` to `uri-reference`, `int32` to `int64`) | additive |
| `anyOf` / `oneOf` option removed | breaking | additive |
| `anyOf` / `oneOf` option added | additive | breaking |
| `anyOf` / `oneOf` added to a schema with nothing to wrap, or beside other rules | breaking | additive |
| `anyOf` / `oneOf` removed in that same case | additive | breaking |
| `inputSchema`, `input_schema` or `parameters` removed from a tool | breaking | n/a |
| `outputSchema` removed | n/a | breaking |
| `inputSchema` or `outputSchema` of a tool no longer says `type: "object"` at its top level, or a new one does not | breaking | breaking, unless the MCP version is set to 2026-07-28 |

Limits are `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `minLength`, `maxLength`, `minItems`, `maxItems`, `minProperties`, `maxProperties`, `multipleOf`, `uniqueItems` and `format`.

## Response schemas

A response schema says in what shape an AI must answer ("structured outputs"). Your code reads the answer, so the Output column applies, with these differences:

| Change | Response schema |
| --- | --- |
| Property added where the old schema has `additionalProperties: false` | additive |
| Required property removed | breaking, counted once |
| The request no longer has a schema, such as `json_schema` replaced by `json_object` | breaking |
| A schema added where there was none | additive |
| OpenAI's `strict: true` turned off or left out | breaking |
| OpenAI's `strict: true` added | additive |
| `name` or `description` of the format | metadata |

These are recognised without a setting (`packages/core/src/responseSchema.ts`): OpenAI's `response_format` and `text.format`, and Anthropic's `output_config.format` and older `output_format`, in a whole request or on their own. Other parts of the request are compared as usual, so its tools are still judged as inputs.

A plain JSON Schema does not say what it is for. It is judged as an input unless the user says otherwise: `--response-schema` in the CLI, or a dropdown on the website. The CLI prints a note when it had to assume.

A format we do not recognise, such as Gemini's, is judged as an input, and both the website and the CLI say that the verdicts can be wrong. The warning never changes the CLI's exit code.

## Testing a real example

The website can check one real tool call or AI answer against both versions (`packages/core/src/example.ts` finds it in the pasted text, `validate.ts` checks it). It never changes the verdict of a comparison.

- **Only certain problems are reported.** Rules we do not check, such as `format` or a `$ref` to another file, are named under "Not checked".
- **A field the new schema allows but does not describe** is pointed out if the old one did describe it. A renamed optional field fails this way, without an error.
- **A missing required input with a default** is not a problem, as in the table above, but is mentioned. In an answer it is a problem, because nothing fills it in.
- **An answer that no longer fits is not called breaking.** Harmless changes, such as a new field, cause it too. And an old answer that still fits proves little, because new answers may differ.
- **What a tool returned** cannot be tested yet.

After changing `validate.ts`, run it against the official [JSON Schema test suite](https://github.com/json-schema-org/JSON-Schema-Test-Suite). On 2026-12-31 the only mismatches were draft 3, custom vocabularies, a draft 7 rule about `$ref` and extreme rounding.

## Explanations

Each change comes with one sentence on why it matters, shown on the website and in both CLI report formats. The sentences are in `packages/core/src/explain.ts` and are matched by the start of the change's title, so **a new or renamed title needs an entry there**. An explanation never repeats names or values from the compared files, and depends on the direction where inputs and outputs differ.

Descriptions are metadata whatever they say: the website marks which words changed (`packages/core/src/words.ts`), but we do not judge the wording. The PR report says only that a description changed, because reports hold no raw values and AI reviewers read them too.

The website's "What we check" pop-up (`apps/schema-diff/src/WhatWeCheck.tsx`) sums up these rules by kind. **A new kind of check needs a line there**; a rule that fits an existing line does not.

## Tool annotations

MCP clients use these hints to decide whether to ask before running a tool and whether to retry it. A missing hint counts as its default, so removing `readOnlyHint: true` is the same as setting it to `false`.

| Hint | Default | Breaking | Additive |
| --- | --- | --- | --- |
| `readOnlyHint` | `false` | `true` to `false` | `false` to `true` |
| `destructiveHint` | `true` | `false` to `true` | `true` to `false` |
| `idempotentHint` | `false` | `true` to `false` | `false` to `true` |

`destructiveHint` and `idempotentHint` are judged only when the tool is not read-only before and after. Other annotations, including `title` and `openWorldHint`, are metadata.

## References

Local `$ref`s (`#/...` and named anchors such as `#User`) are written out in full on both sides before comparing, so moving a schema into `$defs` is not a change. Each tool's `inputSchema` or `outputSchema` resolves against itself. Not expanded: recursive references, external URLs, and a schema needing more than 1000 expansions, which is compared as written.

## Combined schemas

The parts of `allOf` are joined into one schema before comparing: properties and `required` are combined, and the stricter type, `enum` and limit win. `allOf` is left as written when one schema cannot say the same thing, for example two different `pattern`s, or `additionalProperties: false` beside properties added by another part.

## Matching

- **Tools** are matched by name, so reordering is not a change. The name is `name`, or `function.name` (OpenAI), or `type` for built-in tools. This applies to a `tools` array and to a bare top-level array of tools. If two tools share a name, the array is compared by position.
- **`anyOf` / `oneOf` options** are matched by content, then by `type`, `$ref`, `const`, `title` and tag properties. `{ type: 'string' }` against `anyOf: [string, null]` counts as one option added.

## Decisions

- **New output `enum` values do not block** (decided 2026-12-28). A reader may or may not break, and "Stop" is reserved for breakage we are sure of. Removing the whole output `enum` follows the same reasoning.
- **A new output field blocks when the old schema allowed no extras** (decided 2026-12-29). Clients check results against the copy of the schema they already hold, so they reject the new field, even if the new version allows extras. Seen in [getsentry/toolkit#2293](https://github.com/getsentry/toolkit/issues/2293) and [azakhary/humanoit#95](https://github.com/azakhary/humanoit/issues/95). A schema with `patternProperties` does not block, because the name may already have been allowed.
- **A required input with a `default` does not block**, as the problem statement says.
- **A schema without `type: "object"` at its top level blocks** (decided 2026-12-30). On that date we ran the official TypeScript SDKs (`@modelcontextprotocol/sdk` 1.32.3, `@modelcontextprotocol/client` 2.6.0). They refuse the whole tool list, good tools included: for an input in every MCP version, and for an output over MCP 2025-11-25. Also seen in [jholze/omnigent#277](https://github.com/jholze/omnigent/issues/277). It is checked on the files as written (`toolList.ts`), because a type behind a `$ref` or `anyOf` is refused too. A schema that was already refused before is not a change.
- **The user says which MCP version matters; we do not guess it** (decided 2026-12-30). MCP 2026-07-28 allows any output schema, so the verdict depends on the oldest version that the users' apps support, and a file cannot show that. The setting is `--mcp-version` in the CLI, `MCP_VERSION` in the PR check template, and a dropdown on the website, shown only when it matters. The default is 2025-11-25, because a wrong block is visible and easy to fix, while a wrong pass breaks apps silently.
- **`resultType`, `ttlMs` or `cacheScope` beside `tools` only add a hint.** They show that the list was saved over 2026-07-28. The official server SDK (2.6.0) wraps such an output in an object for older apps, so the hint says to save the list again over 2025-11-25. They cannot decide the verdict, because MCP Inspector 2.21.0 leaves them out.
- **An incomplete list only warns** (decided 2026-12-30). A `nextCursor` means that more tools are on another page, so the comparison may be wrong, but nothing is known to be broken. `null` and an empty text are ignored, because some servers send them on the last page.
- **A new field in a response schema does not block** (decided 2026-12-31). OpenAI and Anthropic require `additionalProperties: false` in every response schema, so it does not show that the reading code refuses new fields. Blocking would flag every added field.
- **Loosening an output limit does not block**, for the same reason as output `enum` values.
- **Adding `type: "object"`** to a tool's input schema or next to `properties` is not a restriction.
- **Nothing under `default`, `examples`, `example`, `const`, `_meta` or `annotations`** is read as a schema rule. The tool hints above are the exception.
- **A tool that stops being read-only, becomes destructive or stops being idempotent blocks** (decided 2026-12-29). The server's claim may be wrong, but clients act on it.
- **A missing `required` or `properties` means empty**, so adding the first one is compared item by item.
- **`integer` is a subset of `number`.**
- **Keywords are only keywords outside `properties`.** A property may be named `required`, `enum`, `outputSchema`, `description` or `type`.

## Known gaps

Observed on 2026-12-28. Each is a candidate fix; write the failing test first.

| Change | Reported as today |
| --- | --- |
| `pattern` changed to another one | metadata (which is stricter cannot be decided reliably) |
| `not` changes | not judged by direction |
| Changes behind an external `$ref` | only the `$ref` text is compared |
| Changes inside an `allOf` that cannot be joined | judged part by part, by position |

The first three were left on purpose (decided 2026-12-28) until someone needs them.

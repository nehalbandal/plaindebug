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
- An **output** (`outputSchema`) breaks readers when it guarantees less.

A new rule must be decided for both directions.

## Rules

| Change | Input | Output |
| --- | --- | --- |
| Tool removed | breaking | breaking |
| Tool added | additive | additive |
| Property removed | breaking | breaking |
| Optional property added | additive | additive |
| Required property added | breaking | additive |
| Existing property becomes required | breaking | additive |
| Property no longer required | additive | breaking |
| Type narrowed (`number` to `integer`) | breaking | additive |
| Type widened (`integer` to `number`) | additive | breaking |
| `enum` value removed | breaking | additive |
| `enum` value added | additive | additive |
| `enum` added where there was none | breaking | additive |
| `enum` removed entirely | additive | additive |
| `additionalProperties` becomes `false` | breaking | not interpreted |
| `additionalProperties: false` lifted | additive | not interpreted |
| `outputSchema` removed | n/a | breaking |

## Decisions

- **New output `enum` values do not block** (decided 2026-12-28). A reader may or may not break, and "Stop" is reserved for breakage we are sure of. Removing the whole output `enum` follows the same reasoning.
- **A missing `required` or `properties` means empty**, so adding the first one is compared item by item.
- **`integer` is a subset of `number`.**
- **Keywords are only keywords outside `properties`.** A property may be named `required`, `enum` or `outputSchema`.

## Known gaps

Observed on 2026-12-28. Each is a candidate fix; write the failing test first.

| Change | Reported as today |
| --- | --- |
| New required input that has a `default` | breaking (the problem statement only blocks inputs without one) |
| `maxLength` or `pattern` added, `minimum` raised | metadata |
| `type` added to an untyped property | metadata |
| An `anyOf` option removed (compared by position) | metadata |
| `additionalProperties` changed to a schema | metadata |
| `inputSchema` removed from a tool | metadata |
| OpenAI-style tools (`function.name`) reordered | noise: compared by position, not name |
| A bare top-level array of tools reordered | noise: only arrays under a `tools` key are matched by name |

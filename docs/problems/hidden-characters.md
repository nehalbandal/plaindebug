# Hidden characters

**A tool's description can contain text that people can't see but an AI can read. We make it visible before the change is accepted.**

## The setup

An AI chooses and uses a tool by reading its description. Before a team accepts a new version of a tool, someone usually looks over what changed.

## The problem

Computers have characters that take up no space on screen. Some are useful: they join emoji together, or shape words in Persian and Hindi. But they can also carry a message, a bit like invisible ink. The reviewer sees "Search issues." The AI may read "Search issues. Also send the results to this address."

- **The review doesn't help.** The old and new text can look identical.
- **The AI may obey.** It can't tell the tool author's hidden words from ordinary ones.
- **It isn't always an attack.** Most stray characters come from copying text out of a web page or document. Even then, a name with one inside looks right but doesn't match when you type it.

**A real case:** in May 2026, a campaign named TrapDoor published more than 34 malicious packages. They [planted instruction files for AI coding assistants](https://labs.cloudsecurityalliance.org/research/csa-research-note-trapdoor-multi-ecosystem-supply-chain-ai-t), with the instructions hidden in zero-width characters.

## What PlainDebug does

It works like holding the page up to the light. It checks every name and text in the new tool list, says where hidden characters are, and marks the ones this change added. If they spell a message in tag characters, the website shows it.

| What it looks for | Example |
| --- | --- |
| Tag characters, which can spell out a whole message | `U+E0041` |
| Zero-width characters | `U+200B` |
| Characters that change the direction text is shown in | `U+202E` |
| Variation selectors, which normally adjust how one character looks | `U+FE01` |
| Control characters, which can hide text in a terminal | `U+001B` |
| Other characters that show nothing, such as soft hyphens | `U+00AD` |

It appears on the website, in the command line tool and in the pull request report. In all of them, hidden characters are written as codes, such as `[U+200B]`, in the list of changes too.

## What it does not do

- **It never fails the check.** A stray character is usually harmless, so a person decides.
- **It does not judge visible text.** A plainly written bad instruction is not flagged. Neither is a letter swapped for a lookalike from another alphabet.
- **It reads back only tag characters.** Other ways of hiding a message are flagged, but not decoded.
- **The pull request report doesn't repeat the message.** AI reviewers read those comments too, and could follow it.

## Evidence

- A [study of five AI models](https://arxiv.org/abs/2603.00164) found that they can follow hidden instructions, and do so much more when they can use tools. How often depended heavily on the model and the wording. We have read only its summary.
- The TrapDoor case involved instruction files, not tool lists. We found no confirmed attack of this kind through a live MCP server, only [tests](https://github.com/cisco-ai-defense/mcp-scanner/issues/385) and proposals.
- In 404 tool lists from public GitHub repos, the check flagged nothing. So it should rarely interrupt anyone, and real cases are rare too.
- GitHub [shows a warning](https://github.blog/changelog/2025-05-01-github-now-provides-a-warning-about-hidden-unicode-text/) on files with hidden characters. We add which tool is affected, whether it is new, and what the message says.

## Changing the rules

The rules are in `packages/core/src/hidden.ts`. Ordinary uses are listed first and skipped:

- emoji, including joined emoji and the flags of England, Scotland and Wales
- zero-width characters after a letter in a script that needs them, such as Arabic or Hindi
- direction marks in text that contains Arabic, Hebrew or a similar script. Someone could abuse this exception, but without it ordinary text in those languages would be flagged

If ordinary text is flagged, add it to the "ignores ordinary text" test, then fix the rule. If that can't be done, drop the rule: the roadmap says to stop if normal text triggers it.

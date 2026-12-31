# Breaking changes

**A small edit to a tool can break every app that uses it, and nobody notices until later. We flag it before it goes live.**

## The setup

An AI uses **tools** to do things, such as searching documents. Each tool comes with a description of what it needs and what it gives back, like a form with labelled boxes. Other people's apps are built around that form.

## The problem

Someone improves the form. They rename a box, make an optional box required, or change what comes back. It looks harmless, and their own tests pass. But the apps built around the old form still fill it in the old way.

- **It often fails quietly.** The AI may get an empty answer and carry on as if nothing happened.
- **The person who made the change doesn't see it.** The people using the tool do.
- **It is hard to spot in a review**, because a one-word rename looks like tidying up.

**A real case:** a tool from Sentry started returning one extra piece of information. Apps holding the old form had been told to accept nothing extra, so they [rejected the results](https://github.com/getsentry/toolkit/issues/2293).

**One bad form can hide all the others.** Many apps read the whole tool list at once. If one tool describes its boxes or its answer in a way the app does not accept, the app [refuses the entire list](https://github.com/jholze/omnigent/issues/277), so every tool disappears.

**It also happens to answers.** Many apps ask an AI to answer by filling in a fixed form, so that their code can read the answer. If someone renames a box on that form, or lets the AI leave one empty, the code that reads it can fail. This form is called a response schema.

## What PlainDebug does

It compares the old and new versions of the tool list, or of a response schema, and sorts every change:

- **Breaking:** apps that worked yesterday can fail. This fails the pull request check.
- **Additive:** something new is offered or allowed.
- **Metadata:** wording, and anything our rules do not interpret.

Each change comes with one sentence on why it matters, such as "Calls that do not send it can now be rejected."

An AI picks a tool by reading its description, so a small rewording can matter: "Search issues" and "Search open issues" lead to different answers. When a description changes, the website marks the words that were added or removed, so you don't have to compare two paragraphs by eye.

You can also paste one real call or answer from your logs on the website, and see which boxes no longer fit. It is one case, not proof: other calls can still break.

The same two files always give the same answer, because it uses fixed rules rather than an AI. It works on the website, on the command line and on pull requests.

A server with many tools can send its list in pages. If a file holds only one page, we say so, because the comparison may then miss tools or call them removed.

## What it does not do

- **It does not run your tools.** It compares descriptions, so it can't see a change in behaviour that the description doesn't mention.
- **"Metadata" does not mean safe.** A reworded description can change how an AI uses a tool. We show what changed, but do not judge whether the new wording is better.

The exact rules are in [DIFF_RULES.md](../DIFF_RULES.md).

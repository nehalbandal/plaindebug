#!/usr/bin/env node
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  checkHiddenCharacters,
  checkProviders,
  diffJson,
  explainChange,
  findIncompleteLists,
  formatMarkdownSummary,
  mcpVersions,
  redactChange,
  redactJson,
  type JsonValue,
} from '@plaindebug/core';

const usage = `Usage: plaindebug-diff [options] <baseline.json|-> <candidate.json|->

Compare MCP, OpenAI or Anthropic tool definitions locally. Also warns when Anthropic
or OpenAI is likely to refuse a candidate tool. Warnings never change the exit code.

Options:
  --fail-on <breaking|none>  Exit 1 for breaking changes (default: breaking)
  --format <markdown|json>   Output format (default: markdown)
  --mcp-version <version>    Oldest MCP version that apps using the tools support:
                             2025-11-25, also for older ones (default), or 2026-07-28
  --out <path>               Write output to a file, creating parent directories
  -h, --help                 Show this help

Use '-' for one input to read its JSON content from stdin.`;

type ParsedInput = { value: JsonValue } | { error: string };
type ParsedCommandLine = {
  values: {
    'fail-on'?: string;
    format?: string;
    'mcp-version'?: string;
    out?: string;
    help?: boolean;
  };
  positionals: string[];
};
type CommandLineResult =
  | { parsed: ParsedCommandLine }
  | { error: string };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fail(message: string): number {
  process.stderr.write(`Error: ${message}\n`);
  return 2;
}

function parseJson(text: string, label: string): ParsedInput {
  try {
    const value: JsonValue = JSON.parse(text);
    return { value };
  } catch (error) {
    return { error: `Invalid JSON for ${label}: ${messageOf(error)}` };
  }
}

function readInput(path: string, label: string): { text: string } | { error: string } {
  try {
    return { text: path === '-' ? readFileSync(0, 'utf8') : readFileSync(path, 'utf8') };
  } catch (error) {
    const source = path === '-' ? 'stdin' : `file '${path}'`;
    return { error: `Unable to read ${label} from ${source}: ${messageOf(error)}` };
  }
}

function parseCommandLine(args: string[]): CommandLineResult {
  try {
    return {
      parsed: parseArgs({
        args,
        options: {
          'fail-on': { type: 'string' },
          format: { type: 'string' },
          'mcp-version': { type: 'string' },
          out: { type: 'string' },
          help: { type: 'boolean', short: 'h' },
        },
        allowPositionals: true,
        strict: true,
      }),
    };
  } catch (error) {
    return { error: `${messageOf(error)}. Use --help for usage.` };
  }
}

function run(args: string[]): number {
  const commandLine = parseCommandLine(args);
  if ('error' in commandLine) return fail(commandLine.error);
  const { values, positionals } = commandLine.parsed;
  if (values.help) {
    process.stdout.write(`${usage}\n`);
    return 0;
  }
  if (positionals.length !== 2) {
    return fail('Expected exactly two positional arguments. Use --help for usage.');
  }

  const [baselinePath, candidatePath] = positionals;
  if (baselinePath === '-' && candidatePath === '-') {
    return fail("Only one input may be '-' because stdin can be read once.");
  }

  const failOn = values['fail-on'] ?? 'breaking';
  if (failOn !== 'breaking' && failOn !== 'none') {
    return fail(`Invalid --fail-on value '${failOn}'. Expected 'breaking' or 'none'.`);
  }
  const format = values.format ?? 'markdown';
  if (format !== 'markdown' && format !== 'json') {
    return fail(`Invalid --format value '${format}'. Expected 'markdown' or 'json'.`);
  }
  const requestedVersion = values['mcp-version'] ?? mcpVersions[0];
  const mcpVersion = mcpVersions.find((version) => version === requestedVersion);
  if (!mcpVersion) {
    return fail(`Invalid --mcp-version value '${requestedVersion}'. Expected '2025-11-25' (also for older versions) or '2026-07-28'.`);
  }
  if (values.out === '') {
    return fail('--out requires a non-empty path.');
  }

  const baselineInput = readInput(baselinePath, 'baseline');
  if ('error' in baselineInput) return fail(baselineInput.error);
  const candidateInput = readInput(candidatePath, 'candidate');
  if ('error' in candidateInput) return fail(candidateInput.error);

  const baseline = parseJson(baselineInput.text, 'baseline');
  if ('error' in baseline) return fail(baseline.error);
  const candidate = parseJson(candidateInput.text, 'candidate');
  if ('error' in candidate) return fail(candidate.error);

  const changes = diffJson(baseline.value, candidate.value, { mcpVersion });
  const counts = changes.reduce(
    (result, change) => {
      result[change.category] += 1;
      return result;
    },
    { breaking: 0, additive: 0, metadata: 0 },
  );
  const hiddenCharacters = checkHiddenCharacters(candidate.value, baseline.value);
  const providerWarnings = checkProviders(candidate.value, baseline.value);
  const incompleteLists = findIncompleteLists(baseline.value, candidate.value);
  const redactionCount = redactJson(baseline.value).count + redactJson(candidate.value).count;

  let output: string;
  if (format === 'markdown') {
    output = formatMarkdownSummary(changes, {
      redactionCount,
      hiddenCharacters,
      providerWarnings,
      incompleteLists,
      mcpVersion,
    });
  } else {
    const report = redactJson({
      summary: {
        breakingChanges: counts.breaking,
        additiveChanges: counts.additive,
        metadataChanges: counts.metadata,
        redactionCount,
      },
      mcpVersion,
      incompleteLists,
      changes: changes.map(redactChange).map((change) => ({
        id: change.id,
        category: change.category,
        path: change.path,
        title: change.title,
        why: explainChange(change),
        ...(change.before === undefined ? {} : { before: change.before }),
        ...(change.after === undefined ? {} : { after: change.after }),
      })),
      // Without the text itself, which may be a secret that only its key would give away.
      hiddenCharacters: hiddenCharacters.map(({ text: _text, ...finding }) => ({
        ...finding,
        characters: finding.characters.map((entry) => ({ ...entry })),
      })),
      providerWarnings: providerWarnings.map((warning) => ({
        ...warning,
        findings: warning.findings.map((finding) => ({ ...finding })),
      })),
    });
    output = JSON.stringify(report.value, null, 2);
  }
  output += '\n';

  if (values.out !== undefined) {
    const outputPath = resolve(values.out);
    try {
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, output, 'utf8');
    } catch (error) {
      return fail(`Unable to write output file '${values.out}': ${messageOf(error)}`);
    }
  } else {
    process.stdout.write(output);
  }

  return failOn === 'breaking' && counts.breaking > 0 ? 1 : 0;
}

export function runCli(args: string[] = process.argv.slice(2)): number {
  try {
    return run(args);
  } catch (error) {
    // Exit 1 means breaking changes, so a crash must not end with it.
    return fail(`Unable to compare the inputs: ${messageOf(error)}`);
  }
}

if (process.argv[1]) {
  const invokedPath = realpathSync(resolve(process.argv[1]));
  const modulePath = realpathSync(fileURLToPath(import.meta.url));
  if (invokedPath === modulePath) process.exitCode = runCli();
}

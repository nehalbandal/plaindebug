#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  checkHiddenCharacters,
  checkProviders,
  diffJson,
  explainChange,
  findIncompleteLists,
  findSchemaRole,
  formatMarkdownSummary,
  mcpVersions,
  redactChange,
  redactJson,
  type JsonValue,
} from '@plaindebug/core';
import { fail, messageOf, readText, writeOutput } from './io.ts';
import { runRedact } from './redact.ts';

const usage = `Usage: plaindebug-diff [options] <baseline.json|-> <candidate.json|->
       plaindebug-diff redact [options] <file|->

Compare MCP, OpenAI or Anthropic tool definitions, or the response schemas that say in what
shape an AI must answer. Also warns when Anthropic or OpenAI is likely to refuse a candidate
tool. Warnings never change the exit code.

Options:
  --fail-on <breaking|none>  Exit 1 for breaking changes (default: breaking)
  --format <markdown|json>   Output format (default: markdown)
  --mcp-version <version>    Oldest MCP version that apps using the tools support:
                             2025-11-25, also for older ones (default), or 2026-07-28
  --response-schema          Judge two plain JSON Schemas as response schemas, not as tool
                             inputs. Not needed for a request with OpenAI's response_format
                             or text.format, or Anthropic's output_config.format
  --out <path>               Write output to a file, creating parent directories
  -h, --help                 Show this help

Use '-' for one input to read its JSON content from stdin.

To hide secrets in a log or session file before you share it, see 'plaindebug-diff redact --help'.`;

type ParsedInput = { value: JsonValue } | { error: string };
type ParsedCommandLine = {
  values: {
    'fail-on'?: string;
    format?: string;
    'mcp-version'?: string;
    'response-schema'?: boolean;
    out?: string;
    help?: boolean;
  };
  positionals: string[];
};
type CommandLineResult =
  | { parsed: ParsedCommandLine }
  | { error: string };

function parseJson(text: string, label: string): ParsedInput {
  try {
    const value: JsonValue = JSON.parse(text);
    return { value };
  } catch (error) {
    return { error: `Invalid JSON for ${label}: ${messageOf(error)}` };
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
          'response-schema': { type: 'boolean' },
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

  const baselineInput = readText(baselinePath, 'baseline');
  if ('error' in baselineInput) return fail(baselineInput.error);
  const candidateInput = readText(candidatePath, 'candidate');
  if ('error' in candidateInput) return fail(candidateInput.error);

  const baseline = parseJson(baselineInput.text, 'baseline');
  if ('error' in baseline) return fail(baseline.error);
  const candidate = parseJson(candidateInput.text, 'candidate');
  if ('error' in candidate) return fail(candidate.error);

  const role = findSchemaRole(baseline.value, candidate.value);
  if (values['response-schema'] && role !== 'response' && role !== 'unclear') {
    return fail('--response-schema needs two JSON Schemas, or requests that hold one. These files hold neither.');
  }
  const responseSchema = role === 'response' || values['response-schema'] === true;
  if (role === 'unclear' && !responseSchema) {
    process.stderr.write('Note: judged as the input of a tool. If an AI answers in this shape, add --response-schema: the verdicts differ.\n');
  }

  const changes = diffJson(baseline.value, candidate.value, { mcpVersion, responseSchema });
  const isUnrecognized = role === 'other' && changes.length > 0;
  if (isUnrecognized) {
    process.stderr.write('Warning: this format is not recognised, so the verdicts can be wrong. Compare tool lists, requests to OpenAI or Anthropic that hold a response schema, or only the JSON Schemas themselves.\n');
  }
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
      responseSchema,
      isUnrecognized,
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
      responseSchema,
      isUnrecognized,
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

  const writeError = writeOutput(output, values.out);
  if (writeError) return fail(writeError);

  return failOn === 'breaking' && counts.breaking > 0 ? 1 : 0;
}

export function runCli(args: string[] = process.argv.slice(2)): number {
  const isRedact = args[0] === 'redact';
  try {
    return isRedact ? runRedact(args.slice(1)) : run(args);
  } catch (error) {
    // Exit 1 means breaking changes, so a crash must not end with it.
    return fail(`Unable to ${isRedact ? 'clean the text' : 'compare the inputs'}: ${messageOf(error)}`);
  }
}

if (process.argv[1]) {
  const invokedPath = realpathSync(resolve(process.argv[1]));
  const modulePath = realpathSync(fileURLToPath(import.meta.url));
  if (invokedPath === modulePath) process.exitCode = runCli();
}

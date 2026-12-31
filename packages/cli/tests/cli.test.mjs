import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cliPath = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const workspaceCliPath = fileURLToPath(
  new URL('../../../node_modules/@plaindebug/cli/dist/index.js', import.meta.url),
);

function createFixtures(t, baseline, candidate) {
  const directory = mkdtempSync(join(tmpdir(), 'plaindebug-cli-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const baselinePath = join(directory, 'baseline.json');
  const candidatePath = join(directory, 'candidate.json');
  writeFileSync(baselinePath, JSON.stringify(baseline), 'utf8');
  writeFileSync(candidatePath, JSON.stringify(candidate), 'utf8');
  return { directory, baselinePath, candidatePath };
}

function runCli(args, input) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    encoding: 'utf8',
    input,
  });
}

function response(tools) {
  return { jsonrpc: '2.0', id: 1, result: { tools } };
}

test('additive-only changes exit successfully', (t) => {
  const { baselinePath, candidatePath } = createFixtures(
    t,
    response([]),
    response([{ name: 'new_tool', inputSchema: { type: 'object', properties: {} } }]),
  );

  const result = runCli([baselinePath, candidatePath]);

  assert.equal(result.status, 0);
  assert.match(result.stdout, /Tool added: new_tool/);
  assert.equal(result.stderr, '');
});

test('Markdown output omits token estimates and orders changes by severity', (t) => {
  const { baselinePath, candidatePath } = createFixtures(
    t,
    response([
      { name: 'removed_tool', inputSchema: { type: 'object' } },
      { name: 'existing_tool', description: 'Before' },
    ]),
    response([
      { name: 'existing_tool', description: 'After' },
      { name: 'added_tool', inputSchema: { type: 'object' } },
    ]),
  );

  const result = runCli([baselinePath, candidatePath]);

  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout, /Approx\. token delta/);
  assert.ok(result.stdout.indexOf('| Breaking |') < result.stdout.indexOf('| Additive |'));
  assert.ok(result.stdout.indexOf('| Additive |') < result.stdout.indexOf('| Metadata |'));
});

test('breaking changes follow the selected fail-on policy', (t) => {
  const { baselinePath, candidatePath } = createFixtures(
    t,
    response([{ name: 'removed_tool', inputSchema: { type: 'object' } }]),
    response([]),
  );

  const blocking = runCli([baselinePath, candidatePath]);
  const nonBlocking = runCli(['--fail-on', 'none', baselinePath, candidatePath]);

  assert.equal(blocking.status, 1);
  assert.match(blocking.stdout, /Tool removed: removed_tool/);
  assert.equal(nonBlocking.status, 0);
});

test('reads either input from stdin', (t) => {
  const baseline = response([]);
  const candidate = response([{ name: 'stdin_tool', inputSchema: { type: 'object' } }]);
  const { baselinePath, candidatePath } = createFixtures(t, baseline, candidate);

  const baselineFromStdin = runCli(['-', candidatePath], JSON.stringify(baseline));
  const candidateFromStdin = runCli([baselinePath, '-'], JSON.stringify(candidate));

  assert.equal(baselineFromStdin.status, 0);
  assert.match(baselineFromStdin.stdout, /Tool added: stdin_tool/);
  assert.equal(candidateFromStdin.status, 0);
  assert.match(candidateFromStdin.stdout, /Tool added: stdin_tool/);
});

test('reads the files that PowerShell saves, and refuses files that are not text', (t) => {
  const { baselinePath, candidatePath } = createFixtures(t, {}, {});
  const baseline = `\uFEFF${JSON.stringify(response([{ name: 'café' }]))}\r\n`;
  writeFileSync(candidatePath, `\uFEFF${JSON.stringify(response([]))}\r\n`, 'utf8');
  for (const encoding of ['utf16le', 'utf8']) {
    writeFileSync(baselinePath, baseline, encoding);
    for (const result of [
      runCli([baselinePath, candidatePath]),
      runCli(['-', candidatePath], readFileSync(baselinePath)),
    ]) {
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stdout, /Tool removed: café/);
    }
  }

  writeFileSync(baselinePath, Buffer.from([1, 0, 2]));
  const binary = runCli([baselinePath, candidatePath]);
  assert.equal(binary.status, 2);
  assert.match(binary.stderr, /Unable to read baseline: file '.*' is not text/);
});

test('rejects using stdin for both inputs', () => {
  const result = runCli(['-', '-'], '{}');

  assert.equal(result.status, 2);
  assert.match(result.stderr, /Only one input may be '-'/);
});

test('invalid JSON and missing files exit with usage-error status', (t) => {
  const { directory, baselinePath, candidatePath } = createFixtures(t, response([]), response([]));
  writeFileSync(baselinePath, '{invalid', 'utf8');
  const invalidJson = runCli([baselinePath, candidatePath]);
  const missingFile = runCli([join(directory, 'missing.json'), candidatePath]);

  assert.equal(invalidJson.status, 2);
  assert.match(invalidJson.stderr, /Invalid JSON for baseline/);
  assert.equal(missingFile.status, 2);
  assert.match(missingFile.stderr, /Unable to read baseline/);
});

test('JSON output is redacted and --out creates missing directories', (t) => {
  const baseline = response([{
    name: 'lookup',
    description: 'Contact alice@example.com',
    inputSchema: { type: 'object' },
  }]);
  const candidate = response([{
    name: 'lookup',
    description: 'Contact bob@example.com',
    inputSchema: { type: 'object' },
  }]);
  const { directory, baselinePath, candidatePath } = createFixtures(t, baseline, candidate);

  const stdoutResult = runCli(['--format', 'json', baselinePath, candidatePath]);
  assert.equal(stdoutResult.status, 0);
  const stdoutReport = JSON.parse(stdoutResult.stdout);
  assert.equal(stdoutReport.summary.metadataChanges, 1);
  assert.match(JSON.stringify(stdoutReport), /\[REDACTED\]/);
  assert.doesNotMatch(JSON.stringify(stdoutReport), /alice@example\.com|bob@example\.com/);

  const outputPath = join(directory, 'nested', 'reports', 'diff.json');
  const fileResult = runCli(['--format', 'json', '--out', outputPath, baselinePath, candidatePath]);
  assert.equal(fileResult.status, 0);
  assert.equal(fileResult.stdout, '');
  const fileReport = JSON.parse(readFileSync(outputPath, 'utf8'));
  assert.equal(fileReport.summary.metadataChanges, 1);
  assert.doesNotMatch(JSON.stringify(fileReport), /alice@example\.com|bob@example\.com/);
  assert.equal(dirname(outputPath), join(directory, 'nested', 'reports'));
});

test('help prints usage without requiring input paths', () => {
  const result = runCli(['--help']);

  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: plaindebug-diff/);
  assert.equal(result.stderr, '');
});

test('runs correctly through the installed workspace package symlink', () => {
  const result = spawnSync(process.execPath, [workspaceCliPath, '--help'], {
    encoding: 'utf8',
  });

  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: plaindebug-diff/);
});

test('newly added restrictions block the check', (t) => {
  const property = { type: 'string' };
  const open = { type: 'object', properties: { id: property } };
  const guaranteed = { ...open, required: ['id'] };
  const tool = (inputSchema, outputSchema = guaranteed) => response([{ name: 't', inputSchema, outputSchema }]);

  for (const candidate of [
    tool(guaranteed),
    tool({ ...open, properties: { id: { ...property, enum: ['a'] } } }),
    tool({ ...open, additionalProperties: false }),
    tool(open, open),
  ]) {
    const { baselinePath, candidatePath } = createFixtures(t, tool(open), candidate);
    assert.equal(runCli([baselinePath, candidatePath]).status, 1);
  }
});

test('a comparison that crashes exits with an error, not as a breaking change', (t) => {
  const { baselinePath, candidatePath } = createFixtures(t, {}, {});
  const nested = (value) => `${'{"a":'.repeat(100_000)}${value}${'}'.repeat(100_000)}`;
  writeFileSync(baselinePath, nested(1), 'utf8');
  writeFileSync(candidatePath, nested(2), 'utf8');

  const result = runCli([baselinePath, candidatePath]);

  assert.equal(result.status, 2);
  assert.match(result.stderr, /^Error: Unable to compare/);
  assert.equal(result.stdout, '');
});

test('provider warnings appear in both formats and never fail the check', (t) => {
  const { baselinePath, candidatePath } = createFixtures(
    t,
    response([{ name: 'a', inputSchema: { type: 'object' } }]),
    response([
      { name: 'a', inputSchema: { type: 'object' } },
      { name: 'add_comment', inputSchema: { type: 'object', anyOf: [{ required: ['body'] }] } },
    ]),
  );

  const markdown = runCli([baselinePath, candidatePath]);
  assert.equal(markdown.status, 0);
  assert.match(markdown.stdout, /\| Anthropic, OpenAI \| .*`add_comment` \(anyOf\) \(new\) \|/);

  const json = runCli(['--format', 'json', baselinePath, candidatePath]);
  assert.equal(json.status, 0);
  const [warning] = JSON.parse(json.stdout).providerWarnings;
  assert.equal(warning.rule, 'root-union');
  assert.deepEqual(warning.findings, [{ tool: 'add_comment', detail: 'anyOf', isNew: true }]);
  assert.ok(warning.sources.every((source) => source.startsWith('https://')));

  const unchanged = runCli(['--format', 'json', baselinePath, baselinePath]);
  assert.deepEqual(JSON.parse(unchanged.stdout).providerWarnings, []);
});

test('reports hidden characters without failing or repeating the text', (t) => {
  const tool = (description, password) => ({
    name: 'search', description, inputSchema: { type: 'object', default: { password } },
  });
  const { baselinePath, candidatePath } = createFixtures(
    t, response([tool('Search.', 'x')]), response([tool('Search.\u{E0068}\u{E0069}', 'hunter2\u200B')]),
  );
  const markdown = runCli([baselinePath, candidatePath]);
  assert.equal(markdown.status, 0);
  assert.match(markdown.stdout, /search\.description` \(new\) \| Tag character ×2/);

  const json = runCli(['--format', 'json', baselinePath, candidatePath]);
  assert.equal(json.status, 0);
  const { hiddenCharacters } = JSON.parse(json.stdout);
  assert.deepEqual(hiddenCharacters.map(({ message, isNew }) => [message, isNew]), [['hi', true], [undefined, true]]);
  for (const text of [markdown.stdout, JSON.stringify(hiddenCharacters)]) assert.ok(!text.includes('hunter2'));
});

test('JSON output hides changed values that only their key gives away', (t) => {
  const document = (secret) => response([{
    name: 'login',
    inputSchema: {
      type: 'object',
      properties: {
        password: { type: 'string', default: secret },
        api_key: { type: 'string', enum: [secret] },
        state: { type: 'string', enum: [`open-${secret.length}`] },
        nested: { type: 'object', default: { auth: { client_secret: [secret, { deep: secret }] } } },
        removable: { type: 'object', default: secret === 'old-value' ? { token: secret } : {} },
      },
      required: ['password'],
    },
    _meta: {
      env: [{ name: 'DB_PASSWORD', value: secret }],
      headers: { Cookie: secret },
      max_tokens: secret.length,
      region: `eu-${secret.length}`,
    },
  }]);
  const withoutDefault = document('new-value-2');
  delete withoutDefault.result.tools[0].inputSchema.properties.password.default;

  for (const candidate of [document('new-value-2'), withoutDefault]) {
    const { baselinePath, candidatePath } = createFixtures(t, document('old-value'), candidate);
    const json = runCli(['--format', 'json', baselinePath, candidatePath]);
    const markdown = runCli([baselinePath, candidatePath]);
    for (const { stdout } of [json, markdown]) assert.doesNotMatch(stdout, /old-value|new-value/);

    // The change itself is still reported, and ordinary values stay readable.
    const { changes } = JSON.parse(json.stdout);
    const find = (end) => changes.find(({ path }) => path.endsWith(end));
    assert.match(markdown.stdout, /api_key\.enum` \| Enum value removed \|/);
    assert.match(markdown.stdout, /state\.enum` \| Enum value removed: open-9 \|/);
    assert.equal(find('password.default').before, '[REDACTED]');
    assert.equal(find('env.[0].value').after, '[REDACTED]');
    assert.deepEqual([find('max_tokens').before, find('max_tokens').after], [9, 11]);
    assert.deepEqual([find('region').before, find('region').after], ['eu-9', 'eu-11']);
  }
});

test('rejects unknown option values and an unwritable output path', (t) => {
  const { baselinePath, candidatePath } = createFixtures(t, response([]), response([]));

  for (const [args, message] of [
    [['--format', 'xml'], /Invalid --format value/],
    [['--fail-on', 'all'], /Invalid --fail-on value/],
    [['--mcp-version', '2025-06-18'], /Invalid --mcp-version value '2025-06-18'. Expected '2025-11-25' \(also for older/],
    // A file cannot also be a directory.
    [['--out', join(baselinePath, 'report.md')], /Unable to write output file/],
  ]) {
    const result = runCli([...args, baselinePath, candidatePath]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, message);
  }
});

test('fails when an output schema would get the whole list refused', (t) => {
  const tool = (outputSchema) => ({ name: 't', inputSchema: { type: 'object' }, outputSchema });
  const { baselinePath, candidatePath } = createFixtures(
    t, response([tool({ type: 'object', properties: {} })]), response([tool({ properties: {} })]),
  );
  const result = runCli([baselinePath, candidatePath]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Output schema without type "object" \| Apps on MCP 2025-11-25/);

  const newer = runCli(['--mcp-version', '2026-07-28', baselinePath, candidatePath]);
  assert.equal(newer.status, 0);
  assert.match(newer.stdout, /Checked for/);
  const json = runCli(['--mcp-version', '2026-07-28', '--format', 'json', baselinePath, candidatePath]);
  assert.equal(JSON.parse(json.stdout).mcpVersion, '2026-07-28');
  const older = runCli(['--mcp-version', '2025-11-25', baselinePath, candidatePath]);
  assert.equal(older.stdout, result.stdout);
});

test('warns about an incomplete list without changing the exit code or showing the cursor', (t) => {
  const page = response([]);
  page.result.nextCursor = 'cursor-value';
  const { baselinePath, candidatePath } = createFixtures(t, response([]), page);
  const markdown = runCli([baselinePath, candidatePath]);
  assert.equal(markdown.status, 0);
  assert.match(markdown.stdout, /The candidate tool list is incomplete/);
  assert.doesNotMatch(markdown.stdout, /cursor-value/);
  const json = runCli(['--format', 'json', baselinePath, candidatePath]);
  assert.deepEqual(JSON.parse(json.stdout).incompleteLists, ['candidate']);
});

test('redact cleans a session file, reports on stderr and keeps the original', (t) => {
  const { directory, baselinePath } = createFixtures(t, {}, {});
  const source = '{"user":"maya@example.com","password":"hunter22"}\r\n{ "note": "ok" }\r\n{"text":"mail maya@example.com"}\r\n';
  const expected = '{"user":"[EMAIL_1]","password":"[SECRET_1]"}\r\n{ "note": "ok" }\r\n{"text":"mail [EMAIL_1]"}\r\n';
  writeFileSync(baselinePath, source, 'utf8');

  const printed = runCli(['redact', baselinePath]);
  assert.equal(printed.status, 0);
  assert.equal(printed.stdout, expected);
  assert.match(printed.stderr, /^3 lines, read as JSON Lines\.\nHidden:\n/);
  assert.match(printed.stderr, /Email +2 places, 1 different value, first on line 1, 3\n/);
  assert.doesNotMatch(printed.stderr, /maya|hunter22/);

  const outputPath = join(directory, 'new', 'cleaned.jsonl');
  const saved = runCli(['redact', '--out', outputPath, baselinePath]);
  assert.equal(saved.status, 0);
  assert.equal(saved.stdout, '');
  assert.equal(readFileSync(outputPath, 'utf8'), expected);
  assert.equal(readFileSync(baselinePath, 'utf8'), source);
});

test('redact reads stdin, UTF-16 files and JSON, and can keep personal data', (t) => {
  const { baselinePath } = createFixtures(t, {}, {});
  const log = runCli(['redact', '--secrets-only', '-'], 'user=maya@example.com DB_PASSWORD=hunter22\n');
  assert.equal(log.stdout, 'user=maya@example.com DB_PASSWORD=[SECRET_1]\n');
  assert.match(log.stderr, /Personal data, such as emails and phone numbers, is not hidden/);

  writeFileSync(baselinePath, '\uFEFF{"email":"maya@example.com"}\r\n', 'utf16le');
  assert.equal(runCli(['redact', baselinePath]).stdout, '{\n  "email": "[EMAIL_1]"\n}\n');

  const nothing = runCli(['redact', '-'], 'all good\n');
  assert.equal(nothing.stdout, 'all good\n');
  assert.match(nothing.stderr, /Found nothing to hide/);
});

test('redact refuses wrong usage with exit code 2 and no output', (t) => {
  const { directory, baselinePath, candidatePath } = createFixtures(t, { a: 1 }, {});
  const binaryPath = join(directory, 'photo.png');
  writeFileSync(binaryPath, Buffer.from([1, 0, 2]));
  const cases = [
    [['redact'], /Expected exactly one file/],
    [['redact', baselinePath, candidatePath], /Expected exactly one file/],
    [['redact', '--format', 'json', baselinePath], /Unknown option '--format'/],
    [['redact', join(directory, 'missing.log')], /Unable to read the text from file/],
    [['redact', binaryPath], /is not text/],
    [['redact', '--out', '', baselinePath], /non-empty path/],
    [['redact', '--out', join(directory, '.', 'baseline.json'), baselinePath], /keep the original/],
    [['redact', '--out', directory, baselinePath], /Unable to write output file/],
  ];
  for (const [args, message] of cases) {
    const result = runCli(args);
    assert.equal(result.status, 2, args.join(' '));
    assert.equal(result.stdout, '');
    assert.match(result.stderr, message);
  }
  assert.equal(readFileSync(baselinePath, 'utf8'), '{"a":1}');
  assert.match(runCli(['redact', '--help']).stdout, /plaindebug-diff redact \[options\] <file\|->/);
});

test('judges plain schemas as response schemas only with --response-schema', (t) => {
  const schema = (required) => ({ type: 'object', properties: { note: { type: 'string' } }, required });
  const { baselinePath, candidatePath } = createFixtures(t, schema(['note']), schema([]));

  const asInput = runCli([baselinePath, candidatePath]);
  assert.equal(asInput.status, 0);
  assert.match(asInput.stderr, /add --response-schema/);

  const asResponse = runCli(['--response-schema', '--format', 'json', baselinePath, candidatePath]);
  assert.equal(asResponse.status, 1);
  assert.equal(asResponse.stderr, '');
  assert.equal(JSON.parse(asResponse.stdout).responseSchema, true);
});

test('recognises a request format without the option, and rejects the option for tools', (t) => {
  const request = (type) => ({
    response_format: { type: 'json_schema', json_schema: { name: 'a', strict: true, schema: { type: 'object', properties: { n: { type } } } } },
  });
  const requests = createFixtures(t, request('string'), request('integer'));
  const result = runCli([requests.baselinePath, requests.candidatePath]);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /Judged as:/);

  const tools = createFixtures(t, response([]), response([]));
  assert.equal(runCli(['--response-schema', tools.baselinePath, tools.candidatePath]).status, 2);
});

test('warns about a format it does not recognise, without changing the exit code', (t) => {
  const gemini = (required) => ({
    generationConfig: { responseSchema: { type: 'object', properties: { note: { type: 'string' } }, required } },
  });
  const loosened = createFixtures(t, gemini(['note']), gemini([]));
  const markdown = runCli([loosened.baselinePath, loosened.candidatePath]);
  assert.equal(markdown.status, 0);
  assert.match(markdown.stderr, /^Warning: this format is not recognised/);
  assert.match(markdown.stdout, /verdicts can be wrong/);

  const json = runCli(['--format', 'json', loosened.baselinePath, loosened.candidatePath]);
  assert.equal(JSON.parse(json.stdout).isUnrecognized, true);

  const tightened = createFixtures(t, gemini([]), gemini(['note']));
  assert.equal(runCli([tightened.baselinePath, tightened.candidatePath]).status, 1);

  const same = runCli([loosened.baselinePath, loosened.baselinePath]);
  assert.equal(same.status, 0);
  assert.equal(same.stderr, '');

  const tools = createFixtures(t, response([]), response([{ name: 'a', inputSchema: { type: 'object' } }]));
  const known = runCli(['--format', 'json', tools.baselinePath, tools.candidatePath]);
  assert.equal(known.stderr, '');
  assert.equal(JSON.parse(known.stdout).isUnrecognized, false);
});

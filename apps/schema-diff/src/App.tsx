import { useEffect, useMemo, useRef, useState } from 'react';
import {
  checkHiddenCharacters,
  checkProviders,
  diffJson,
  explainChange,
  findIncompleteLists,
  findSchemaRole,
  formatMarkdownSummary,
  redactJson,
  revealHidden,
  type ChangeCategory,
  type DiffChange,
  type JsonValue,
  type McpVersion,
} from '@plaindebug/core';
import { ExamplePanel } from './ExamplePanel';
import { HiddenCharactersPanel } from './HiddenCharactersPanel';
import { ProviderWarnings } from './ProviderWarnings';
import { TextChange } from './TextChange';
import { WhatWeCheck } from './WhatWeCheck';
import { answerSample, baselineResponseSample, baselineSample, callSample, candidateResponseSample, candidateSample } from './samples';
import responseWorkflow from './response-schema-gate.yml?raw';
import workflowTemplate from '../../../.github/workflows/mcp-contract-gate.yml?raw';

type ParsedInput = { value?: JsonValue; error?: string };
type Filter = 'all' | ChangeCategory;

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

function parseInput(text: string): ParsedInput {
  try {
    return { value: JSON.parse(text) as JsonValue };
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    const message = error.message;
    const position = Number(message.match(/position\s+(\d+)/i)?.[1]);
    if (!Number.isFinite(position)) return { error: message };
    const line = text.slice(0, position).split('\n').length;
    return { error: `Line ${line}: ${message}` };
  }
}

function valueSummary(value: JsonValue | undefined) {
  if (value === undefined) return '—';
  const text = revealHidden(typeof value === 'string' ? value : JSON.stringify(value));
  return text.length > 110 ? `${text.slice(0, 107)}...` : text;
}

const categoryLabel: Record<ChangeCategory, string> = {
  breaking: 'Breaking',
  additive: 'Additive',
  metadata: 'Metadata',
};

const toolSnippets = {
  cli: `git show "origin/main:mcp/tools.json" |
  npx @plaindebug/cli --out mcp-contract-diff.md - mcp/tools.json`,
  // The same file the README tells people to copy, so the two cannot differ.
  github: workflowTemplate.replaceAll('\r\n', '\n'),
};

const responseSnippets = {
  cli: `git show "origin/main:schemas/answer.json" |
  npx @plaindebug/cli --response-schema --out response-schema-diff.md - schemas/answer.json`,
  github: responseWorkflow.replaceAll('\r\n', '\n'),
};

export default function App() {
  const [baselineText, setBaselineText] = useState(pretty(baselineSample));
  const [candidateText, setCandidateText] = useState(pretty(candidateSample));
  const [exampleText, setExampleText] = useState('');
  const [othersOpen, setOthersOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [mcpVersion, setMcpVersion] = useState<McpVersion>('2025-11-25');
  const [plainSchemaIs, setPlainSchemaIs] = useState<'input' | 'response'>('input');
  const [includePii, setIncludePii] = useState(true);
  const [copyMessage, setCopyMessage] = useState('');
  const [automationOpen, setAutomationOpen] = useState(false);
  const [automationMode, setAutomationMode] = useState<'cli' | 'github'>('cli');
  const [automationCopyMessage, setAutomationCopyMessage] = useState('');
  const [snippetCopied, setSnippetCopied] = useState(false);
  const automationReturnFocusRef = useRef<HTMLElement | null>(null);
  const automationDialogRef = useRef<HTMLDialogElement>(null);
  const automationCloseRef = useRef<HTMLButtonElement>(null);
  const automationCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const dialog = automationDialogRef.current;
    if (!dialog) return;
    if (automationOpen) {
      if (!dialog.open) dialog.showModal();
      automationCloseRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
      automationReturnFocusRef.current?.focus();
      automationReturnFocusRef.current = null;
    }
  }, [automationOpen]);

  useEffect(() => () => {
    if (automationCopyTimerRef.current !== null) clearTimeout(automationCopyTimerRef.current);
  }, []);

  const baseline = useMemo(() => parseInput(baselineText), [baselineText]);
  const candidate = useMemo(() => parseInput(candidateText), [candidateText]);
  const example = useMemo(() => exampleText.trim() ? parseInput(exampleText) : {}, [exampleText]);
  // A plain schema does not say what it is for, so then the user is asked.
  const schemaRole = findSchemaRole(baseline.value, candidate.value);
  const isResponse = schemaRole === 'response' || (schemaRole === 'unclear' && plainSchemaIs === 'response');
  // Offered only beside the schemas that it belongs to.
  const exampleSample = baselineText === pretty(baselineSample) && candidateText === pretty(candidateSample)
    ? pretty(callSample)
    : baselineText === pretty(baselineResponseSample) && candidateText === pretty(candidateResponseSample)
      ? pretty(answerSample) : undefined;
  const automationSnippets = isResponse ? responseSnippets : toolSnippets;
  const changes = (baseline.value !== undefined && candidate.value !== undefined
    ? diffJson(baseline.value, candidate.value, { mcpVersion, responseSchema: isResponse })
    : []).sort((left, right) => {
      const priority: Record<ChangeCategory, number> = {
        breaking: 0,
        additive: 1,
        metadata: 2,
      };
      return priority[left.category] - priority[right.category];
    });
  // These need only the new tool list, so they work before an old one is pasted.
  const hiddenCharacters = useMemo(
    () => candidate.value === undefined ? [] : checkHiddenCharacters(candidate.value, baseline.value),
    [baseline, candidate],
  );
  const providerWarnings = useMemo(
    () => candidate.value === undefined ? [] : checkProviders(candidate.value, baseline.value),
    [baseline, candidate],
  );
  // Asked only when the answer matters, and still shown after the answer removes the change.
  const versionMatters = useMemo(
    () => baseline.value !== undefined && candidate.value !== undefined
      && diffJson(baseline.value, candidate.value).some(({ title }) => title.startsWith('Output schema without type')),
    [baseline, candidate],
  );
  const incompleteLists = findIncompleteLists(baseline.value, candidate.value);
  const visibleChanges = filter === 'all'
    ? changes
    : changes.filter((change) => change.category === filter);
  const redactedBaseline = baseline.value === undefined
    ? undefined
    : redactJson(baseline.value, { includePii });
  const redactedCandidate = candidate.value === undefined
    ? undefined
    : redactJson(candidate.value, { includePii });
  const redactionCount = (redactedBaseline?.count ?? 0) + (redactedCandidate?.count ?? 0);

  async function copyText(
    text: string,
    success: string,
    updateStatus: (message: string) => void = setCopyMessage,
  ): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      updateStatus(success);
      return true;
    } catch (error) {
      updateStatus(
        `Copy failed: ${error instanceof Error ? error.message : 'clipboard access was denied.'}`,
      );
      return false;
    }
  }

  function openAutomationDialog(trigger: HTMLElement) {
    automationReturnFocusRef.current = trigger;
    setAutomationMode('cli');
    setAutomationCopyMessage('');
    setSnippetCopied(false);
    setAutomationOpen(true);
  }

  function closeAutomationDialog() {
    if (automationCopyTimerRef.current !== null) {
      clearTimeout(automationCopyTimerRef.current);
      automationCopyTimerRef.current = null;
    }
    setSnippetCopied(false);
    setAutomationOpen(false);
    setAutomationCopyMessage('');
  }

  function selectAutomationMode(mode: 'cli' | 'github') {
    if (automationCopyTimerRef.current !== null) {
      clearTimeout(automationCopyTimerRef.current);
      automationCopyTimerRef.current = null;
    }
    setSnippetCopied(false);
    setAutomationCopyMessage('');
    setAutomationMode(mode);
  }

  async function copyAutomationSnippet() {
    if (automationCopyTimerRef.current !== null) {
      clearTimeout(automationCopyTimerRef.current);
      automationCopyTimerRef.current = null;
    }
    const copied = await copyText(
      automationSnippets[automationMode],
      'Snippet copied.',
      setAutomationCopyMessage,
    );
    setSnippetCopied(copied);
    if (!copied) return;
    automationCopyTimerRef.current = setTimeout(() => {
      setSnippetCopied(false);
      setAutomationCopyMessage('');
      automationCopyTimerRef.current = null;
    }, 1400);
  }

  function copyRedacted(value: JsonValue | undefined, label: string) {
    if (value === undefined) {
      setCopyMessage(`Cannot copy ${label}: fix the JSON parse error first.`);
      return;
    }
    const result = redactJson(value, { includePii });
    void copyText(pretty(result.value), `${label} copied with ${result.count} redactions.`);
  }

  const filters: Filter[] = ['all', 'breaking', 'additive', 'metadata'];
  const counts = {
    breaking: changes.filter((change) => change.category === 'breaking').length,
    additive: changes.filter((change) => change.category === 'additive').length,
    metadata: changes.filter((change) => change.category === 'metadata').length,
  };
  const canCompare = baseline.value !== undefined && candidate.value !== undefined;
  const othersCount = counts.additive + counts.metadata;
  // Breaking changes are never folded away. The others are, when they would bury them.
  const isFolded = filter === 'all' && counts.breaking > 0 && othersCount > 2;
  const firstChanges = isFolded ? changes.filter(({ category }) => category === 'breaking') : visibleChanges;
  const otherChanges = isFolded ? changes.filter(({ category }) => category !== 'breaking') : [];

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="PlainDebug home">
          <span className="brand-mark" aria-hidden="true">{'{ }'}</span>
          <span>PlainDebug <span className="brand-divider">/</span> Schema Diff</span>
        </a>
        <a className="button button-muted header-learn-link" href="/learn/contract-diffs/">
          Learn
        </a>
      </header>

      <dialog
        ref={automationDialogRef}
        id="automation-dialog"
        className="automation-dialog"
        aria-labelledby="automation-title"
        aria-describedby="automation-summary"
        onCancel={(event) => {
          event.preventDefault();
          closeAutomationDialog();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            closeAutomationDialog();
          }
        }}
        onClick={(event) => {
          if (event.target === automationDialogRef.current) closeAutomationDialog();
        }}
      >
        <div className="automation-dialog-content">
          <div className="automation-dialog-heading">
            <div>
              <p className="eyebrow">LOCAL CONTRACT GATE</p>
              <h2 id="automation-title">Automate Schema Diff</h2>
            </div>
            <button
              ref={automationCloseRef}
              type="button"
              className="button dialog-close"
              aria-label="Close automation help"
              onClick={closeAutomationDialog}
            >
              ×
            </button>
          </div>
          <p id="automation-summary" className="automation-summary">
            Local-only contract checks for PRs and pre-commit hooks, using the same redaction and breaking-change rules as this web UI.
          </p>
          <div className="automation-tabs" role="group" aria-label="Automation example">
            <button
              type="button"
              className={`button ${automationMode === 'cli' ? 'automation-tab-selected' : ''}`}
              aria-pressed={automationMode === 'cli'}
              onClick={() => {
                selectAutomationMode('cli');
              }}
            >
              CLI / stdin
            </button>
            <button
              type="button"
              className={`button ${automationMode === 'github' ? 'automation-tab-selected' : ''}`}
              aria-pressed={automationMode === 'github'}
              onClick={() => {
                selectAutomationMode('github');
              }}
            >
              GitHub Actions
            </button>
          </div>
          <div className="automation-code-container">
            <pre className="automation-code"><code>{automationSnippets[automationMode]}</code></pre>
            <button
              type="button"
              className="automation-code-copy"
              aria-label={snippetCopied ? 'Snippet copied' : `Copy ${automationMode === 'cli' ? 'CLI / stdin' : 'GitHub Actions'} snippet`}
              title={snippetCopied ? 'Copied' : 'Copy snippet'}
              onClick={() => void copyAutomationSnippet()}
            >
              {snippetCopied ? (
                <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                  <path d="m4 10 4 4 8-8" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                  <rect x="7" y="6" width="9" height="11" rx="1.5" />
                  <path d="M12 6V4.5A1.5 1.5 0 0 0 10.5 3h-6A1.5 1.5 0 0 0 3 4.5v9A1.5 1.5 0 0 0 4.5 15H7" />
                </svg>
              )}
            </button>
          </div>
          <p className="automation-copy-message" role="status" aria-live="polite">
            {automationCopyMessage}
          </p>
          <dl className="automation-exit-codes">
            <div><dt><code>0</code></dt><dd>No blocking changes</dd></div>
            <div><dt><code>1</code></dt><dd>Breaking changes detected</dd></div>
            <div><dt><code>2</code></dt><dd>Invalid input or usage</dd></div>
          </dl>
        </div>
      </dialog>

      <section className="intro">
        <div>
          <p className="eyebrow">AI CONTRACT INSPECTOR</p>
          <h1>Schema Diff <span>&amp; Redactor</span></h1>
          <p className="intro-copy">
            Compare tool contracts and AI response schemas, catch breaking changes, and safely share redacted JSON.
          </p>
          <p className="trust-line">Runs in this tab. Nothing is uploaded. Verify in DevTools → Network.</p>
        </div>
        <div className="intro-action-stack">
          <button
            type="button"
            className="button automation-trigger"
            aria-haspopup="dialog"
            aria-expanded={automationOpen}
            aria-controls="automation-dialog"
            onClick={(event) => openAutomationDialog(event.currentTarget)}
          >
            <span className="automation-terminal" aria-hidden="true">&gt;_</span>
            Run in Git checks
          </button>
          <div className="intro-actions">
            <button className="button button-muted" onClick={() => {
              setBaselineText(pretty(baselineSample));
              setCandidateText(pretty(candidateSample));
              setExampleText('');
              setCopyMessage('');
            }}>Load tool sample</button>
            <button className="button button-muted" onClick={() => {
              setBaselineText(pretty(baselineResponseSample));
              setCandidateText(pretty(candidateResponseSample));
              setExampleText('');
              setCopyMessage('');
            }}>Load response sample</button>
            <button className="button button-muted" onClick={() => {
              setBaselineText(candidateText);
              setCandidateText(baselineText);
            }}>⇄ Swap</button>
          </div>
        </div>
      </section>

      <section className="editor-grid" aria-label="JSON inputs">
        <Editor
          title="Baseline / Old"
          label="Paste the OLD tools/list response"
          placeholder="Paste the OLD tools/list response, or a response schema"
          value={baselineText}
          error={baseline.error}
          onChange={setBaselineText}
        />
        <Editor
          title="Candidate / New"
          label="Paste the NEW tools/list response"
          placeholder="Paste the NEW tools/list response, or a response schema"
          value={candidateText}
          error={candidate.error}
          onChange={setCandidateText}
        />
      </section>

      <section className="verdict-bar" aria-live="polite">
        <p>
          {canCompare
            ? <><strong>{counts.breaking} breaking {counts.breaking === 1 ? 'change' : 'changes'}</strong> · {othersCount} others</>
            : 'Fix the JSON errors above to see the verdict.'}
          {hiddenCharacters.length > 0 && (
            <> · <a className="provider-count" href="#hidden-characters">
              hidden characters in {hiddenCharacters.length} {hiddenCharacters.length === 1 ? 'place' : 'places'}
            </a></>
          )}
          {providerWarnings.length > 0 && (
            <> · <a className="provider-count" href="#provider-warnings">
              {providerWarnings.length} provider {providerWarnings.length === 1 ? 'warning' : 'warnings'}
            </a></>
          )}
        </p>
        <div className="verdict-actions">
          {/* The CLI cannot judge a format it does not recognise. */}
          {canCompare && schemaRole !== 'other' && (
            <button
              type="button"
              className="automation-result-link"
              aria-haspopup="dialog"
              aria-expanded={automationOpen}
              aria-controls="automation-dialog"
              onClick={(event) => openAutomationDialog(event.currentTarget)}
            >
              Automate this check in CI →
            </button>
          )}
          <button
            className="button button-primary"
            disabled={!canCompare}
            onClick={() => {
              const markdown = formatMarkdownSummary(changes, {
                redactionCount,
                includePii,
                hiddenCharacters,
                providerWarnings,
                incompleteLists,
                mcpVersion: versionMatters ? mcpVersion : undefined,
                responseSchema: isResponse,
                isUnrecognized: schemaRole === 'other' && changes.length > 0,
              });
              void copyText(markdown, 'Markdown summary copied with sensitive patterns redacted.');
            }}
          >
            Copy Markdown summary
          </button>
        </div>
      </section>
      {/* Without a change there is nothing to test, but a pasted example never disappears. */}
      {((canCompare && changes.length > 0 && schemaRole !== 'other') || exampleText !== '') && (
        <ExamplePanel
          baseline={baseline.value}
          candidate={candidate.value}
          isResponse={isResponse}
          text={exampleText}
          example={example}
          sample={exampleSample}
          onChange={setExampleText}
        />
      )}
      {incompleteLists.length > 0 && (
        <p className="incomplete-note" role="status">
          <strong>
            {incompleteLists.length === 2
              ? 'Both tool lists are incomplete.'
              : `The ${incompleteLists[0] === 'baseline' ? 'old' : 'new'} tool list is incomplete.`}
          </strong>{' '}
          <code>nextCursor</code> means that the server has more tools on another page, so changes can be
          missing or wrong here. Paste every page as one list to compare them all.
        </p>
      )}
      {canCompare && schemaRole === 'other' && changes.length > 0 && (
        <p className="incomplete-note" role="status">
          <strong>We don't recognise this format, so the verdicts can be wrong.</strong>{' '}
          Paste a tool list, a request to OpenAI or Anthropic that holds a response schema, or only the JSON Schema itself.
        </p>
      )}
      {copyMessage && <p className="copy-message" role="status">{copyMessage}</p>}

      <section className="redactor-bar" aria-label="Local redaction">
        <div>
          <span className="redactor-icon" aria-hidden="true">✦</span>
          <div>
            <strong>Local redactor</strong>
            <p>Pattern-based scan for credentials and sensitive field names; review before sharing.</p>
            <a className="redactor-learn" href="/learn/payload-redaction/">Learn about payload redaction →</a>
          </div>
        </div>
        <label className="toggle-label">
          <input
            type="checkbox"
            checked={includePii}
            onChange={(event) => setIncludePii(event.target.checked)}
          />
          Also redact personal data &amp; IDs
        </label>
        <span className="redaction-count">
          {redactionCount} {redactionCount === 1 ? 'redaction' : 'redactions'} found
        </span>
        <div className="redactor-buttons">
          <button className="button button-small" onClick={() => copyRedacted(baseline.value, 'Baseline')}>
            Copy redacted old
          </button>
          <button className="button button-small" onClick={() => copyRedacted(candidate.value, 'Candidate')}>
            Copy redacted new
          </button>
        </div>
      </section>

      <section className="diff-panel">
        <div className="diff-heading">
          <div>
            <p className="eyebrow">SEMANTIC ANALYSIS</p>
            <div className="changes-title">
              <h2>Changes <span className="change-total">{changes.length}</span></h2>
              <WhatWeCheck />
            </div>
          </div>
          {canCompare && schemaRole === 'unclear' && (
            <label className="version-choice">
              This schema describes
              <select value={plainSchemaIs} onChange={(event) => setPlainSchemaIs(event.target.value as 'input' | 'response')}>
                <option value="input">what an AI sends to a tool</option>
                <option value="response">what an AI answers with</option>
              </select>
            </label>
          )}
          {canCompare && schemaRole === 'response' && (
            <p className="version-choice">Judged as a response schema: the shape an AI must answer in.</p>
          )}
          {versionMatters && (
            <label className="version-choice">
              Oldest MCP version your users' apps support
              <select value={mcpVersion} onChange={(event) => setMcpVersion(event.target.value as McpVersion)}>
                <option value="2025-11-25">2025-11-25 or older</option>
                <option value="2026-07-28">2026-07-28 or newer</option>
              </select>
            </label>
          )}
        </div>
        <nav className="filter-pills" aria-label="Filter changes">
          {filters.map((item) => (
            <button
              key={item}
              className={`filter-pill ${filter === item ? 'selected' : ''}`}
              aria-pressed={filter === item}
              onClick={() => setFilter(item)}
            >
              {item === 'all' ? 'All' : categoryLabel[item]}
              {item !== 'all' && <span>{counts[item]}</span>}
            </button>
          ))}
        </nav>
        <div className="change-list" aria-live="polite">
          {baseline.error || candidate.error
            ? <div className="empty-state">Fix the JSON errors above to compare these payloads.</div>
            : visibleChanges.length === 0
              ? <div className="empty-state">
                {changes.length ? 'No changes in this category.' : <>No semantic changes detected. <WhatWeCheck /></>}
              </div>
              : firstChanges.map((change) => <ChangeRow key={change.id} change={change} />)}
          {isFolded && (
            <button
              type="button"
              className="others-toggle"
              aria-expanded={othersOpen}
              onClick={() => setOthersOpen(!othersOpen)}
            >
              {othersOpen ? 'Hide' : 'Show'} {othersCount} other changes that do not block ({[
                counts.additive > 0 && `${counts.additive} additive`,
                counts.metadata > 0 && `${counts.metadata} metadata`,
              ].filter(Boolean).join(', ')})
            </button>
          )}
          {othersOpen && otherChanges.map((change) => <ChangeRow key={change.id} change={change} />)}
        </div>
      </section>

      <HiddenCharactersPanel findings={hiddenCharacters} />

      <ProviderWarnings warnings={providerWarnings} />

      <footer>
        Review redaction counts before sharing exported JSON.
      </footer>
    </main>
  );
}

function Editor({
  title,
  label,
  placeholder,
  value,
  error,
  onChange,
}: {
  title: string;
  label: string;
  placeholder: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className={`editor-card ${error ? 'has-error' : ''}`}>
      <div className="editor-heading">
        <div><span className="editor-dot" /><h2>{title}</h2></div>
        <div className="editor-controls">
          <span>JSON</span>
          <button type="button" className="editor-clear" onClick={() => onChange('')}>
            Clear
          </button>
        </div>
      </div>
      <label className="visually-hidden" htmlFor={title.startsWith('Baseline') ? 'baseline-json' : 'candidate-json'}>{label}</label>
      <textarea
        id={title.startsWith('Baseline') ? 'baseline-json' : 'candidate-json'}
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${title.startsWith('Baseline') ? 'baseline' : 'candidate'}-error` : undefined}
      />
      <div className={`editor-status ${error ? 'error-text' : ''}`}>
        {error
          ? <span id={`${title.startsWith('Baseline') ? 'baseline' : 'candidate'}-error`}>⚠ {error}</span>
          : <span>Valid JSON · Parsed locally</span>}
      </div>
    </div>
  );
}

function ChangeRow({ change }: { change: DiffChange }) {
  const { before, after } = change;
  const isReworded = change.title === 'Description changed' && typeof before === 'string' && typeof after === 'string';
  return (
    <article className="change-row">
      <span className={`change-badge ${change.category}`}>{categoryLabel[change.category]}</span>
      <div className="change-content">
        <div className="change-title-row">
          <strong>{revealHidden(change.title)}</strong>
          <code>{revealHidden(change.path)}</code>
        </div>
        <p className="change-why">{explainChange(change)}</p>
        {isReworded && <TextChange before={before} after={after} />}
        {!isReworded && (before !== undefined || after !== undefined) && (
          <div className="value-comparison">
            {before !== undefined && <span className="old-value">{valueSummary(before)}</span>}
            {after !== undefined && <span className="new-value">{valueSummary(after)}</span>}
          </div>
        )}
      </div>
    </article>
  );
}

import { useMemo, useState } from 'react';
import {
  diffJson,
  estimateTokens,
  redactJson,
  type ChangeCategory,
  type DiffChange,
  type JsonValue,
} from './analysis';
import { baselineSample, candidateSample } from './samples';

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
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 110 ? `${text.slice(0, 107)}...` : text;
}

const categoryLabel: Record<ChangeCategory, string> = {
  breaking: 'Breaking',
  additive: 'Additive',
  metadata: 'Metadata',
};

function summarizeMarkdown(
  changes: DiffChange[],
  oldTokens: number | undefined,
  newTokens: number | undefined,
  redactions: number,
) {
  const delta = oldTokens === undefined || newTokens === undefined
    ? 'Unavailable (invalid JSON)'
    : `${newTokens - oldTokens >= 0 ? '+' : ''}${newTokens - oldTokens} tokens (${oldTokens} → ${newTokens})`;
  const rows = changes.length
    ? changes.map((change) => `| ${categoryLabel[change.category]} | \`${change.path}\` | ${change.title} |`)
    : ['| — | — | No semantic changes detected |'];
  return [
    '## Schema diff summary',
    '',
    `**Approx. token delta:** ${delta}`,
    `**Sensitive values redacted from JSON exports:** ${redactions}`,
    '',
    '| Category | Path | Change |',
    '| --- | --- | --- |',
    ...rows,
    '',
    '---',
    '*Generated locally (zero uploads) with [agent-devtools](https://agent-devtools.nihalbandal9.workers.dev/schema-diff/)*',
  ].join('\n');
}

export default function App() {
  const [baselineText, setBaselineText] = useState(pretty(baselineSample));
  const [candidateText, setCandidateText] = useState(pretty(candidateSample));
  const [filter, setFilter] = useState<Filter>('all');
  const [includePii, setIncludePii] = useState(true);
  const [copyMessage, setCopyMessage] = useState('');
  const baseline = useMemo(() => parseInput(baselineText), [baselineText]);
  const candidate = useMemo(() => parseInput(candidateText), [candidateText]);
  const changes = (baseline.value !== undefined && candidate.value !== undefined
    ? diffJson(baseline.value, candidate.value)
    : []).sort((left, right) => {
      const priority: Record<ChangeCategory, number> = {
        breaking: 0,
        additive: 1,
        metadata: 2,
      };
      return priority[left.category] - priority[right.category];
    });
  const visibleChanges = filter === 'all'
    ? changes
    : changes.filter((change) => change.category === filter);
  const oldTokens = baseline.value === undefined ? undefined : estimateTokens(baseline.value);
  const newTokens = candidate.value === undefined ? undefined : estimateTokens(candidate.value);
  const redactedBaseline = baseline.value === undefined
    ? undefined
    : redactJson(baseline.value, { includePii });
  const redactedCandidate = candidate.value === undefined
    ? undefined
    : redactJson(candidate.value, { includePii });
  const redactionCount = (redactedBaseline?.count ?? 0) + (redactedCandidate?.count ?? 0);

  async function copyText(text: string, success: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage(success);
    } catch (error) {
      setCopyMessage(
        `Copy failed: ${error instanceof Error ? error.message : 'clipboard access was denied.'}`,
      );
    }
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

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Agent DevTools home">
          <span className="brand-mark" aria-hidden="true">{'{ }'}</span>
          <span>Agent DevTools <span className="brand-divider">/</span> Schema Diff</span>
        </a>
        <a className="button button-muted header-learn-link" href="/learn/contract-diffs/">
          Learn
        </a>
      </header>

      <section className="intro">
        <div>
          <p className="eyebrow">MCP CONTRACT INSPECTOR</p>
          <h1>Schema Diff <span>&amp; Redactor</span></h1>
          <p className="intro-copy">
            Compare tool contracts, catch breaking changes, and safely share redacted JSON.
          </p>
          <p className="trust-line">Runs in this tab. Nothing is uploaded. Verify in DevTools → Network.</p>
        </div>
        <div className="intro-actions">
          <button className="button button-muted" onClick={() => {
            setBaselineText(pretty(baselineSample));
            setCandidateText(pretty(candidateSample));
            setCopyMessage('');
          }}>Load sample</button>
          <button className="button button-muted" onClick={() => {
            setBaselineText(candidateText);
            setCandidateText(baselineText);
          }}>⇄ Swap</button>
        </div>
      </section>

      <section className="editor-grid" aria-label="JSON inputs">
        <Editor
          title="Baseline / Old"
          label="Paste the OLD tools/list response"
          placeholder="Paste the OLD tools/list response"
          value={baselineText}
          error={baseline.error}
          onChange={setBaselineText}
        />
        <Editor
          title="Candidate / New"
          label="Paste the NEW tools/list response"
          placeholder="Paste the NEW tools/list response"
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
        </p>
        <button
          className="button button-primary"
          disabled={!canCompare}
          onClick={() => {
            const markdown = summarizeMarkdown(changes, oldTokens, newTokens, redactionCount);
            const redactedSummary = redactJson(markdown, { includePii }).value;
            if (typeof redactedSummary !== 'string') {
              setCopyMessage('Could not redact Markdown summary.');
              return;
            }
            const safeMarkdown = redactedSummary;
            void copyText(safeMarkdown, 'Markdown summary copied with sensitive patterns redacted.');
          }}
        >
          Copy Markdown summary
        </button>
      </section>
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
          Also redact email, IPv4 &amp; UUID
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
            <h2>Changes <span className="change-total">{changes.length}</span></h2>
          </div>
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
              ? <div className="empty-state">{changes.length ? 'No changes in this category.' : 'No semantic changes detected.'}</div>
              : visibleChanges.map((change) => <ChangeRow key={change.id} change={change} />)}
        </div>
      </section>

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
  return (
    <article className="change-row">
      <span className={`change-badge ${change.category}`}>{categoryLabel[change.category]}</span>
      <div className="change-content">
        <div className="change-title-row">
          <strong>{change.title}</strong>
          <code>{change.path}</code>
        </div>
        {(change.before !== undefined || change.after !== undefined) && (
          <div className="value-comparison">
            {change.before !== undefined && <span className="old-value">{valueSummary(change.before)}</span>}
            {change.after !== undefined && <span className="new-value">{valueSummary(change.after)}</span>}
          </div>
        )}
      </div>
    </article>
  );
}

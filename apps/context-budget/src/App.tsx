import { useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateBudget,
  estimateTokens,
  getTrimSuggestions,
  minifyJsonSavings,
  parseToolBreakdown,
  topContributors,
  type ContextBucket,
  type EstimatorMode,
} from './budget';
import { buildMarkdownReport } from './report';
import { SAMPLE_BUCKETS } from './sample';

const WINDOW_PRESETS = {
  '128K': 128_000,
  '200K': 200_000,
  '1M': 1_000_000,
} as const;

const formatNumber = (value: number) => new Intl.NumberFormat('en-US').format(value);
const formatMoney = (value: number) => `$${value.toFixed(value < 0.01 ? 4 : 2)}`;

export default function App() {
  const [buckets, setBuckets] = useState<ContextBucket[]>(() => structuredClone(SAMPLE_BUCKETS));
  const [preset, setPreset] = useState<keyof typeof WINDOW_PRESETS | 'Custom'>('128K');
  const [customWindow, setCustomWindow] = useState(128_000);
  const [outputReserve, setOutputReserve] = useState(4_096);
  const [mode, setMode] = useState<EstimatorMode>('balanced');
  const [pricePerMillion, setPricePerMillion] = useState(3);
  const [callsPerDay, setCallsPerDay] = useState(1_000);
  const [copyStatus, setCopyStatus] = useState('');
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const windowSize = preset === 'Custom' ? customWindow : WINDOW_PRESETS[preset];
  const windowLabel = preset === 'Custom' ? `Custom (${formatNumber(windowSize)})` : preset;

  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);

  const costs = useMemo(() => buckets.filter((bucket) => bucket.enabled).map((bucket) => ({
    bucket,
    tokens: estimateTokens(bucket.content, mode, bucket.kind),
    share: 0,
  })), [buckets, mode]);
  const used = costs.reduce((total, item) => total + item.tokens, 0);
  const summary = calculateBudget(windowSize, outputReserve, used);
  const bucketCosts = costs.map((item) => ({
    ...item,
    share: used > 0 ? Math.round((item.tokens / used) * 100) : 0,
  }));
  const toolsByBucket = new Map(
    costs
      .filter(({ bucket }) => bucket.id === 'tools')
      .map(({ bucket }) => [bucket.id, parseToolBreakdown(bucket.content, mode)]),
  );
  const contributors = topContributors(bucketCosts, toolsByBucket, used);
  const suggestions = getTrimSuggestions(bucketCosts, toolsByBucket, mode);
  const pricePerCall = (summary.used * pricePerMillion) / 1_000_000;
  const monthlyCost = pricePerCall * callsPerDay * 30;
  const costPerThousand = pricePerCall * 1_000;
  const isWarning = summary.percent > 75 && summary.percent <= 100;
  const isOverflow = summary.overflow > 0;
  const report = buildMarkdownReport({
    windowLabel,
    windowSize,
    outputReserve,
    costs: bucketCosts,
    summary,
    contributors,
    suggestions,
    mode,
  });
  const segments = bucketCosts.reduce<Array<{ color: string; x: number; width: number }>>(
    (result, { bucket, tokens }) => {
      const denominator = isOverflow ? summary.used : summary.inputBudget;
      const width = denominator > 0
        ? (tokens / denominator) * (isOverflow ? 960 : 1_000)
        : 0;
      if (tokens > 0) {
        const x = result.reduce((end, segment) => Math.max(end, segment.x + segment.width), 0);
        result.push({ color: bucket.color, x, width });
      }
      return result;
    },
    [],
  );

  function updateBucket(id: string, patch: Partial<ContextBucket>) {
    setBuckets((current) => current.map((bucket) => (
      bucket.id === id ? { ...bucket, ...patch } : bucket
    )));
  }

  function loadSample() {
    setBuckets(structuredClone(SAMPLE_BUCKETS));
    setCopyStatus('');
    setCopied(false);
  }

  function clearAll() {
    setBuckets((current) => current.map((bucket) => ({ ...bucket, content: '' })));
    setCopyStatus('');
    setCopied(false);
  }

  function addCustomBucket() {
    const index = buckets.filter((bucket) => bucket.removable).length + 1;
    setBuckets((current) => [...current, {
      id: `custom-${Date.now()}`,
      name: `Custom Bucket ${index}`,
      kind: 'auto',
      color: 'custom',
      content: '',
      enabled: true,
      removable: true,
    }]);
  }

  function minifyTools() {
    const bucket = buckets.find((item) => item.id === 'tools');
    if (!bucket) return;
    const result = minifyJsonSavings(bucket.content, mode);
    if (result.minified === undefined) {
      setCopyStatus('Cannot minify tool JSON: fix the JSON first.');
      return;
    }
    updateBucket('tools', { content: result.minified });
    setCopyStatus(`Tool JSON minified. Approximate savings: ${formatNumber(result.savings)} tokens.`);
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(report);
      setCopyStatus('');
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1_800);
    } catch (error) {
      setCopied(false);
      setCopyStatus(`Copy failed: ${error instanceof Error ? error.message : 'clipboard access was denied.'}`);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Agent DevTools home">
          <span className="brand-mark" aria-hidden="true">{'{ }'}</span>
          <span>Agent DevTools <span className="brand-divider">/</span> Context Budget</span>
        </a>
      </header>

      <section className="intro">
        <div>
          <div className="intro-kicker">
            <p className="eyebrow">CONTEXT WINDOW PLANNER</p>
            <span className="privacy-badge"><span />Local-only · Zero uploads · CSP strict</span>
          </div>
          <div className="intro-title-row">
            <h1>Context &amp; Token Budget <span>Visualizer</span></h1>
            <div className="header-controls">
              <label className="mode-control">
                <span>Estimator Mode</span>
                <select value={mode} onChange={(event) => setMode(event.target.value as EstimatorMode)}>
                  <option value="balanced">Balanced</option>
                  <option value="conservative">Conservative (+15%)</option>
                </select>
              </label>
              <div className="header-actions">
                <button className="button" onClick={loadSample}>Load sample</button>
                <button className="button" onClick={clearAll}>Clear</button>
                <button className="button button-primary" onClick={() => void copyReport()}>
                  {copied ? 'Copied!' : 'Copy Markdown report'}
                </button>
              </div>
            </div>
          </div>
          <p className="intro-copy">
            See what fills your prompt, model the available context, and find deterministic ways to trim.
          </p>
        </div>
      </section>

      <section className="kpi-grid" aria-label="Context budget summary">
        <Kpi label="Total Input" value={`${formatNumber(summary.used)} tokens`} detail="Enabled buckets · approximate" />
        <Kpi label="Output Reserve" value={`${formatNumber(Math.max(0, outputReserve))} tokens`} detail="Excluded from input budget" />
        <Kpi
          label={isOverflow ? 'Over Budget' : 'Remaining'}
          value={`${formatNumber(isOverflow ? summary.overflow : summary.remaining)} tokens`}
          detail={`${summary.percent}% of available input`}
          status={isOverflow ? 'danger' : isWarning ? 'warning' : undefined}
        />
        <div className="kpi-card cost-kpi">
          <span className="kpi-label">Est. Cost / 1K calls</span>
          <strong>{formatMoney(costPerThousand)}</strong>
          <small>{formatMoney(pricePerCall)} / call · {formatMoney(monthlyCost)} / month</small>
        </div>
      </section>

      <section className={`budget-panel ${isOverflow ? 'overflow' : isWarning ? 'warning' : ''}`}>
        <div className="budget-topline">
          <div>
            <p className="eyebrow">INPUT CONTEXT BUDGET</p>
            <h2>{formatNumber(summary.used)} <span>/ {formatNumber(summary.inputBudget)} tokens</span></h2>
          </div>
          <strong className="budget-percent">{summary.percent}%</strong>
        </div>
        <div
          className="budget-track"
          role="progressbar"
          aria-label="Input context budget used"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(summary.percent, 100)}
          aria-valuetext={`${formatNumber(summary.used)} of ${formatNumber(summary.inputBudget)} input tokens${summary.overflow ? `, ${formatNumber(summary.overflow)} over budget` : ''}`}
        >
          <svg className="budget-segments" viewBox="0 0 1000 16" preserveAspectRatio="none" aria-hidden="true">
            {segments.map((segment) => (
              <rect
                key={`${segment.color}-${segment.x}`}
                className={`segment-${segment.color}`}
                x={segment.x}
                y="0"
                width={segment.width}
                height="16"
              />
            ))}
            {isOverflow && <rect className="segment-overflow" x="960" y="0" width="40" height="16" />}
          </svg>
        </div>
        {isOverflow
          ? <p className="budget-message danger-text">Over the available input budget by {formatNumber(summary.overflow)} tokens. Increase the window or trim content.</p>
          : isWarning
            ? <p className="budget-message warning-text">More than 75% of the available input budget is in use.</p>
            : <p className="budget-message">Available for input: {formatNumber(summary.inputBudget)} tokens · Output reserve: {formatNumber(Math.max(0, outputReserve))}</p>}
        <div className="budget-controls">
          <label>
            <span>Context Window</span>
            <select value={preset} onChange={(event) => setPreset(event.target.value as keyof typeof WINDOW_PRESETS | 'Custom')}>
              <option value="128K">128K · standard</option>
              <option value="200K">200K · long context</option>
              <option value="1M">1M</option>
              <option value="Custom">Custom</option>
            </select>
          </label>
          {preset === 'Custom' && (
            <NumberInput label="Custom window" value={customWindow} min={1} onChange={setCustomWindow} />
          )}
          <NumberInput label="Output Reserve" value={outputReserve} min={0} onChange={setOutputReserve} />
          <label className="price-input">
            <span>Input price / 1M tokens ($)</span>
            <input type="number" min="0" step="0.01" value={pricePerMillion} onChange={(event) => setPricePerMillion(nonNegativeNumber(event.target.value))} />
          </label>
          <NumberInput label="Calls / day" value={callsPerDay} min={0} onChange={setCallsPerDay} />
        </div>
      </section>

      <div className="dashboard-grid">
        <section className="bucket-section">
          <div className="section-heading">
            <div><p className="eyebrow">PROMPT COMPONENTS</p><h2>Context Buckets</h2></div>
            <button className="button" onClick={addCustomBucket}>+ Add Custom Bucket</button>
          </div>
          <div className="bucket-list">
            {buckets.map((bucket) => (
              <BucketEditor
                key={bucket.id}
                bucket={bucket}
                tokens={estimateTokens(bucket.content, mode, bucket.kind)}
                tools={bucket.id === 'tools' ? parseToolBreakdown(bucket.content, mode) : []}
                canMinify={bucket.id === 'tools'}
                mode={mode}
                onChange={(patch) => updateBucket(bucket.id, patch)}
                onRemove={() => setBuckets((current) => current.filter((item) => item.id !== bucket.id))}
                onMinify={minifyTools}
              />
            ))}
          </div>
        </section>

        <aside className="insights-column">
          <section className="panel">
            <div className="section-heading compact">
              <div><p className="eyebrow">WHERE TOKENS GO</p><h2>Bloat Breakdown</h2></div>
            </div>
            <div className="legend-list">
              {buckets.map((bucket) => {
                const cost = bucketCosts.find((item) => item.bucket.id === bucket.id);
                return (
                  <div className={`legend-row ${bucket.enabled ? '' : 'disabled'}`} key={bucket.id}>
                    <span className={`legend-swatch bucket-color-${bucket.color}`} />
                    <span className="legend-name">{bucket.name}</span>
                    <strong>{formatNumber(cost?.tokens ?? 0)}</strong>
                    <small>{cost?.share ?? 0}%</small>
                  </div>
                );
              })}
            </div>
            <div className="contributors">
              <h3>Top 5 contributors</h3>
              {contributors.length
                ? <ol>{contributors.map((item) => (
                  <li key={item.id}>
                    <span>{item.label}</span>
                    <strong>{formatNumber(item.tokens)} <small>· {item.percent}%</small></strong>
                  </li>
                ))}</ol>
                : <p className="empty-note">Add content to see the largest contributors.</p>}
            </div>
          </section>

          <section className="panel suggestions-panel">
            <div className="section-heading compact">
              <div><p className="eyebrow">RULE-BASED · LOCAL</p><h2>Trim Suggestions</h2></div>
              <span className="suggestion-count">{suggestions.length}</span>
            </div>
            {suggestions.length
              ? <ul className="suggestion-list">{suggestions.map((suggestion) => (
                <li key={suggestion.id}>
                  <span className="suggestion-icon">↘</span>
                  <div>
                    <strong>{suggestion.title}</strong>
                    <p>{suggestion.detail}</p>
                    {suggestion.savings !== undefined && <small>Potential savings: ~{formatNumber(suggestion.savings)} tokens</small>}
                  </div>
                </li>
              ))}</ul>
              : <p className="empty-note suggestions-empty">No trim rules triggered. The current prompt looks within the configured thresholds.</p>}
          </section>
        </aside>
      </div>

      {copyStatus && <p className="status-message" role="status">{copyStatus}</p>}
      <footer>
        Approximate, deterministic token estimates—not provider tokenizer counts. All processing happens locally in this tab.
      </footer>
    </main>
  );
}

function nonNegativeNumber(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function Kpi({
  label,
  value,
  detail,
  status,
}: {
  label: string;
  value: string;
  detail: string;
  status?: 'warning' | 'danger';
}) {
  return (
    <div className={`kpi-card ${status ?? ''}`}>
      <span className="kpi-label">{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

function NumberInput({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  onChange: (value: number) => void;
}) {
  return (
    <label>
      <span>{label}</span>
      <input type="number" min={min} step="1" value={value} onChange={(event) => onChange(nonNegativeNumber(event.target.value))} />
    </label>
  );
}

function BucketEditor({
  bucket,
  tokens,
  tools,
  canMinify,
  mode,
  onChange,
  onRemove,
  onMinify,
}: {
  bucket: ContextBucket;
  tokens: number;
  tools: ReturnType<typeof parseToolBreakdown>;
  canMinify: boolean;
  mode: EstimatorMode;
  onChange: (patch: Partial<ContextBucket>) => void;
  onRemove: () => void;
  onMinify: () => void;
}) {
  const minify = canMinify ? minifyJsonSavings(bucket.content, mode) : { savings: 0 };
  return (
    <article className={`bucket-card ${bucket.enabled ? '' : 'bucket-disabled'}`}>
      <header className="bucket-header">
        <div className="bucket-title-wrap">
          <span className={`bucket-dot bucket-color-${bucket.color}`} />
          {bucket.removable
            ? <input className="bucket-name-input" aria-label="Custom bucket name" value={bucket.name} onChange={(event) => onChange({ name: event.target.value })} />
            : <h3>{bucket.name}</h3>}
        </div>
        <div className="bucket-header-actions">
          <strong>{formatNumber(tokens)} <small>tokens</small></strong>
          <label className="enable-toggle">
            <input type="checkbox" checked={bucket.enabled} onChange={(event) => onChange({ enabled: event.target.checked })} />
            <span>Include</span>
          </label>
          {bucket.removable && <button className="icon-button" aria-label={`Remove ${bucket.name}`} onClick={onRemove}>×</button>}
        </div>
      </header>
      <textarea
        aria-label={`${bucket.name} content`}
        spellCheck={false}
        value={bucket.content}
        onChange={(event) => onChange({ content: event.target.value })}
        placeholder={bucket.kind === 'json' ? 'Paste JSON here…' : 'Paste or write prompt content here…'}
      />
      {tools.length > 0 && (
        <div className="tool-cost-list">
          {tools.map((tool) => (
            <div key={tool.name}><span>Tool: {tool.name}</span><strong>{formatNumber(tool.tokens)} tokens</strong></div>
          ))}
        </div>
      )}
      <div className="bucket-footer">
        <span>{bucket.kind === 'json' ? 'JSON / code estimate' : bucket.kind === 'prose' ? 'Prose estimate' : 'Auto-detected estimate'} · Approximate, deterministic</span>
        {canMinify && (
          <button className="text-button" disabled={!minify.savings} onClick={onMinify}>
            Minify Tool JSON{minify.savings ? ` · save ~${formatNumber(minify.savings)}` : ''}
          </button>
        )}
      </div>
    </article>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import AnalysisWorker from './workers/analysis.worker?worker';
import { cleanText } from '@plaindebug/core';
import { SAMPLES } from './data/samples';
import { MinifierDiff } from './components/MinifierDiff';
import { buildFixPrompt } from './utils/fixPrompt';
import { formatJsonErrorHint } from './utils/jsonErrorHint';
import { isLogText } from './utils/logText';
import { validateMcpPayload } from './utils/validateMcpPayload';

import type {
  AnalysisResult,
  PayloadMode,
  WorkerResponse,
} from './types/payload';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function App() {
  const [rawJson, setRawJson] = useState(SAMPLES[0].json);
  const [payloadMode, setPayloadMode] = useState<PayloadMode>('auto');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRedactedPreview, setShowRedactedPreview] = useState(false);
  const [redactorMessage, setRedactorMessage] = useState('');
  const [promptCopyMessage, setPromptCopyMessage] = useState('');
  const activeSample = SAMPLES.find((sample) => sample.json === rawJson);
  const validation = useMemo(() => validateMcpPayload(rawJson), [rawJson]);
  const redactionScan = useMemo(() => {
    try {
      JSON.parse(rawJson);
    } catch (parseError) {
      if (parseError instanceof SyntaxError) return null;
      throw parseError;
    }
    return cleanText(rawJson);
  }, [rawJson]);
  const isLog = useMemo(() => isLogText(rawJson), [rawJson]);
  const detectedPatterns = redactionScan?.hidden ?? [];
  const redactionCount = redactionScan?.count ?? 0;
  const errorHint =
    validation.outerError ??
    (error ? formatJsonErrorHint(error, rawJson) : null);
  const errorDetail = validation.outerError
    ? validation.rawErrorMessage
    : error;

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const workerStartErrorRef = useRef<string | null>(null);

  const handleRawJsonChange = (nextRawJson: string) => {
    setRawJson(nextRawJson);
    setShowRedactedPreview(false);
    setRedactorMessage('');
    setPromptCopyMessage('');
  };

  const handlePayloadModeChange = (nextMode: PayloadMode) => {
    setPayloadMode(nextMode);
    setPromptCopyMessage('');
  };

  // Spin up the background Web Worker once when the page loads
  useEffect(() => {
    let worker: Worker;
    try {
      worker = new AnalysisWorker();
    } catch (workerError) {
      // Reported by the analysis effect below, when there is something to analyze.
      workerStartErrorRef.current =
        workerError instanceof Error
          ? workerError.message
          : 'Unable to start the Web Worker.';
      return;
    }

    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      // Ignore stale responses if the user already typed newer JSON
      if (msg.id !== requestIdRef.current) return;

      if (msg.ok && msg.result) {
        setError(null);
        setResult(msg.result);
      } else {
        setResult(null);
        setError(msg.error ?? 'Failed to analyze JSON');
      }
    };

    worker.onerror = (event) => {
      const message = event.message || 'The Web Worker encountered an error.';
      setError(message);
    };

    worker.onmessageerror = () => {
      const message = 'The Web Worker response could not be read.';
      setError(message);
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  // Debounce JSON edits by 150ms so typing stays smooth. The first check runs at once.
  useEffect(() => {
    if (validation.outerError) {
      requestIdRef.current += 1;
      return;
    }

    const timer = window.setTimeout(() => {
      if (workerStartErrorRef.current) {
        setError(workerStartErrorRef.current);
        return;
      }
      const id = ++requestIdRef.current;
      setError(null);
      workerRef.current?.postMessage({ id, rawJson, payloadMode });
    }, requestIdRef.current === 0 ? 0 : 150);

    return () => window.clearTimeout(timer);
  }, [rawJson, payloadMode, validation]);

  const copyRedacted = async () => {
    if (!redactionScan) {
      setRedactorMessage('Enter valid JSON before copying a redacted payload.');
      return;
    }
    try {
      await navigator.clipboard.writeText(redactionScan.text);
      setRedactorMessage(`Copied redacted JSON · ${redactionCount} ${redactionCount === 1 ? 'redaction' : 'redactions'}.`);
    } catch (copyError) {
      setRedactorMessage(
        `Copy failed: ${copyError instanceof Error ? copyError.message : 'clipboard access was denied.'}`,
      );
    }
  };

  const displayResult = validation.outerError ? null : result;
  const visibleFindings = displayResult?.lintFindings ?? [];
  const copyFixPrompt = async () => {
    if (visibleFindings.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildFixPrompt(visibleFindings));
      setPromptCopyMessage('Copied!');
    } catch (copyError) {
      setPromptCopyMessage(
        `Copy failed: ${copyError instanceof Error ? copyError.message : 'clipboard access was denied.'}`,
      );
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <div className="mx-auto w-full max-w-[1360px] space-y-6 px-[34px] pb-8 max-[660px]:px-[14px] max-[660px]:pb-6">
        <header>
          <div className="flex min-h-[68px] items-center justify-between gap-4 border-b border-slate-200">
            <a
              href="/"
              aria-label="PlainDebug home"
              className="inline-flex items-center gap-[11px] text-[13px] font-semibold text-slate-900 no-underline"
            >
              <span className="grid size-[30px] shrink-0 place-items-center rounded-[9px] border border-slate-300 bg-white font-mono text-xs text-sky-700">
                {'{ }'}
              </span>
              <span>
                PlainDebug <span className="px-1 text-slate-400">/</span> MCP Payload Inspector
              </span>
            </a>
            <a
              href="/learn/schema-inspection/"
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-600 no-underline hover:bg-slate-100 hover:text-slate-900"
            >
              What should I check?
            </a>
          </div>

          <div className="pb-0 pt-8">
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <p className="m-0 text-[11px] font-bold tracking-[0.14em] text-slate-500">
                MCP SCHEMA &amp; PAYLOAD INSPECTOR
              </p>
            </div>

            <h1 className="m-0 text-[clamp(25px,3vw,34px)] font-semibold tracking-[-0.045em] text-slate-900">
              MCP Payload Inspector
            </h1>

            <p className="mb-0 mt-2 text-xs text-slate-500">
              Runs in this tab. Nothing is uploaded. Verify in DevTools → Network.
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label="Examples">
              <span className="mr-1 text-sm text-slate-600">Try an example:</span>
              {SAMPLES.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  aria-pressed={sample === activeSample}
                  onClick={() => {
                    handlePayloadModeChange('auto');
                    handleRawJsonChange(sample.json);
                  }}
                  className={`min-h-9 rounded-md border px-3 text-sm ${
                    sample === activeSample
                      ? 'border-sky-600 bg-sky-50 text-sky-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {sample.label}
                </button>
              ))}
            </div>
            {activeSample && (
              <p className="mb-0 mt-3 max-w-[90ch] text-sm text-slate-700">{activeSample.note}</p>
            )}
          </div>
        </header>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <section className="self-start space-y-4 lg:sticky lg:top-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="payload-editor" className="text-xs uppercase tracking-wider text-slate-700">
                  Paste MCP tool definitions or a tools/call response
                </label>
                <button
                  type="button"
                  onClick={() => {
                    handleRawJsonChange('');
                    handlePayloadModeChange('auto');
                  }}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100"
                >
                  Clear
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Payload mode"
                  className="inline-flex rounded border border-slate-300 bg-white p-0.5"
                >
                  {(
                    [
                      ['auto', 'Auto'],
                      ['definitions', 'Tool Schemas'],
                      ['runtime', 'Runtime'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={payloadMode === mode}
                      onClick={() => handlePayloadModeChange(mode)}
                      className={`rounded px-2.5 py-1 text-sm ${
                        payloadMode === mode
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {displayResult?.runtimeSummary && (
                  <span className="text-xs text-slate-600">
                    {displayResult.runtimeSummary.contentItemCount} content items ·{' '}
                    {displayResult.runtimeSummary.repeatedRowArrays} repeated-row arrays ·{' '}
                    {displayResult.runtimeSummary.inlineBlobCount} inline blobs
                  </span>
                )}
                {displayResult && (
                  <span className="text-xs text-slate-600">
                    {displayResult.mode === 'runtime' ? 'Runtime' : 'Definitions'} · {displayResult.format}
                  </span>
                )}
              </div>

              <textarea
                id="payload-editor"
                value={rawJson}
                onChange={(event) => handleRawJsonChange(event.target.value)}
                rows={18}
                spellCheck={false}
                data-gramm="false"
                className="w-full whitespace-pre overflow-x-auto rounded border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-sky-500 focus:outline-none lg:max-h-[55vh] lg:overflow-y-auto"
              />

              {isLog && (
                <p
                  role="status"
                  className="m-0 rounded border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950"
                >
                  This looks like a log or a session file, and the inspector reads one JSON document. To hide
                  secrets in it, paste it into the{' '}
                  <a href="/redact/" className="font-semibold text-sky-800 underline">Redactor</a>.
                </p>
              )}
              {errorHint && !isLog && (
                <div
                  role="alert"
                  className="space-y-1 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900"
                >
                  <p className="font-semibold">
                    {errorHint.title}
                    {errorHint.line !== undefined && (
                      <>
                        {' '}
                        (Line {errorHint.line}
                        {errorHint.column !== undefined
                          ? `, Column ${errorHint.column}`
                          : ''}
                        )
                      </>
                    )}
                  </p>
                  <p>{errorHint.message}</p>
                  <p className="text-xs">{errorHint.hint}</p>
                  <details className="pt-1">
                    <summary className="cursor-pointer text-xs text-rose-700">
                      Technical detail
                    </summary>
                    <p className="mt-1 break-words font-mono text-xs text-rose-700">
                      {errorDetail}
                    </p>
                  </details>
                </div>
              )}
              <section
                className="space-y-2 rounded border border-violet-200 bg-violet-50 px-3 py-2"
                aria-label="Local redactor"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="m-0 text-xs font-semibold text-violet-900">Local Redactor</p>
                    <p className="m-0 mt-1 text-xs text-slate-600">
                      {redactionScan
                        ? redactionCount === 0
                          ? 'No common sensitive patterns detected.'
                          : `${redactionCount} ${redactionCount === 1 ? 'redaction' : 'redactions'} found: ${detectedPatterns.map(({ category, count }) => `${category} (${count})`).join(' · ')}`
                        : 'Enter valid JSON to scan for sensitive patterns.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-expanded={showRedactedPreview}
                      disabled={!redactionScan}
                      onClick={() => setShowRedactedPreview((shown) => !shown)}
                      className="rounded border border-violet-300 bg-white px-2.5 py-1.5 text-xs text-violet-900 hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Preview redacted
                    </button>
                    <button
                      type="button"
                      disabled={!redactionScan}
                      onClick={() => void copyRedacted()}
                      className="rounded border border-violet-300 bg-white px-2.5 py-1.5 text-xs text-violet-900 hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Copy redacted
                    </button>
                  </div>
                </div>
                {redactorMessage && <p className="m-0 text-xs text-violet-900" role="status">{redactorMessage}</p>}
                {showRedactedPreview && redactionScan && (
                  <pre className="m-0 max-h-64 overflow-auto rounded border border-violet-200 bg-white p-3 font-mono text-xs text-slate-800">
                    {redactionScan.text}
                  </pre>
                )}
              </section>
              {!validation.outerError &&
                (validation.embeddedWarnings.length > 0 ||
                  validation.structuralWarnings.length > 0) && (
                  <div
                    role="status"
                    className="space-y-1 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                  >
                    {validation.embeddedWarnings.map((warning) => (
                      <p key={warning.path}>
                        Embedded JSON warning: <code>{warning.path}</code> —{' '}
                        {warning.error.hint}
                      </p>
                    ))}
                    {validation.structuralWarnings.map((warning) => (
                      <p key={warning}>Payload structure: {warning}</p>
                    ))}
                  </div>
                )}
            </div>

            {!validation.outerError && (
              <details className="space-y-2">
                <summary className="cursor-pointer text-sm text-slate-600 underline decoration-slate-300 underline-offset-4 hover:text-slate-900">
                  Safe Formatting Minifier
                </summary>
                <div className="dark-minifier-preview">
                  <MinifierDiff
                    rawJson={rawJson}
                    onApplyMinified={handleRawJsonChange}
                  />
                </div>
              </details>
            )}
          </section>

          <section className="space-y-4" aria-label="Inspection results">
            {!displayResult && !errorHint && (
              <p className="m-0 text-sm text-slate-600">Checking the payload…</p>
            )}
            {displayResult && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <StatCard
                    label={displayResult.mode === 'runtime' ? 'Payload Parts' : 'Tools'}
                    value={displayResult.toolCount.toLocaleString()}
                  />
                  <StatCard label="Payload Size" value={formatBytes(displayResult.totalBytes)} />
                </div>

                <section
                  className="rounded border border-slate-200 bg-white p-4 shadow-xs"
                  aria-labelledby="lint-heading"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2
                      id="lint-heading"
                      className="text-xs font-semibold uppercase tracking-wider text-slate-700"
                    >
                      Structural Lint Findings
                    </h2>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-slate-500">Deterministic · local</span>
                        <button
                          type="button"
                          title="Copies a fix prompt formatted for Claude or Cursor."
                          aria-label="Copy fix prompt for Claude or Cursor"
                          disabled={visibleFindings.length === 0}
                          onClick={() => void copyFixPrompt()}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {promptCopyMessage === 'Copied!' ? 'Copied!' : 'Copy fix prompt'}
                        </button>
                      </div>
                  </div>
                    <p className="mb-3 text-xs text-slate-500">
                      Verify the prompt contains no sensitive values before pasting into Claude or Cursor.
                    </p>
                    {promptCopyMessage && promptCopyMessage !== 'Copied!' && (
                      <p className="mb-3 text-xs text-rose-700" role="status">{promptCopyMessage}</p>
                    )}
                    {promptCopyMessage === 'Copied!' && (
                      <p className="mb-3 text-xs text-emerald-700" role="status">{promptCopyMessage}</p>
                    )}
                  {visibleFindings.length === 0 ? (
                    <p className="m-0 text-sm text-slate-600">
                      No structural findings detected.
                      {validation.embeddedWarnings.length + validation.structuralWarnings.length > 0 &&
                        ' See the warning under the editor.'}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {visibleFindings.map((finding) => (
                        <li
                          key={finding.id}
                          className="rounded border border-slate-200 bg-slate-50 p-3"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <code className="font-mono text-xs font-semibold text-slate-800">
                              {finding.rule}
                            </code>
                            <span className="text-xs text-slate-500">
                              {finding.toolName ?? finding.path ?? 'Payload'}
                            </span>
                          </div>
                          <p className="mb-0 mt-1 text-sm text-slate-600">
                            {finding.message}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}

function StatCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded border border-slate-200 bg-white p-3 shadow-xs">
      <div className="text-xs text-slate-600">{label}</div>
      <div className="text-xl font-medium text-slate-900">
        {value}
      </div>
    </div>
  );
}

export default App;

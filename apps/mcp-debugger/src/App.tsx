import { useEffect, useMemo, useRef, useState } from 'react';
import TokenizerWorker from './workers/tokenizer.worker?worker';
import {
  SAMPLE_MCP_TOOL_CALL_RESULT,
  SAMPLE_MCP_TOOLS_LIST,
} from './data/sampleMcpPayload';
import { MinifierDiff } from './components/MinifierDiff';
import { formatJsonErrorHint } from './utils/jsonErrorHint';
import { validateMcpPayload } from './utils/validateMcpPayload';

import type {
  AnalysisResult,
  PayloadMode,
  TokenizerEncodingId,
  WorkerInitializationStatus,
  WorkerMessage,
} from './types/payload';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function App() {
  const [rawJson, setRawJson] = useState(SAMPLE_MCP_TOOLS_LIST);
  const [payloadMode, setPayloadMode] = useState<PayloadMode>('auto');
  const [encoding, setEncoding] = useState<TokenizerEncodingId>('claude');
  const [workerStatus, setWorkerStatus] =
    useState<WorkerInitializationStatus>({
      status: 'initializing',
      encoding: 'claude',
      initMessage: 'Waiting for initial worker response.',
      lastInitAt: null,
    });
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isEncodingUpdating, setIsEncodingUpdating] = useState(false);
  const validation = useMemo(() => validateMcpPayload(rawJson), [rawJson]);
  const errorHint =
    validation.outerError ??
    (error ? formatJsonErrorHint(error, rawJson) : null);
  const errorDetail = validation.outerError
    ? validation.rawErrorMessage
    : error;

  const workerRef = useRef<Worker | null>(null);
  const encodingRef = useRef<TokenizerEncodingId>('claude');
  const requestIdRef = useRef(0);

  const handleRawJsonChange = (nextRawJson: string) => {
    setRawJson(nextRawJson);
  };

  const handlePayloadModeChange = (nextMode: PayloadMode) => {
    setPayloadMode(nextMode);
  };

  const handleEncodingChange = (nextEncoding: TokenizerEncodingId) => {
    requestIdRef.current += 1;
    setIsEncodingUpdating(
      workerRef.current !== null && workerStatus.status !== 'error'
    );
    encodingRef.current = nextEncoding;
    setWorkerStatus({
      status: 'initializing',
      encoding: nextEncoding,
      initMessage: `Initializing ${nextEncoding} encoder.`,
      lastInitAt: null,
    });
    setEncoding(nextEncoding);
  };

  // Spin up the background Web Worker once when the page loads
  useEffect(() => {
    let worker: Worker;
    try {
      worker = new TokenizerWorker();
    } catch (workerError) {
      const message =
        workerError instanceof Error
          ? workerError.message
          : 'Unable to start the Web Worker.';
      setWorkerStatus({
        status: 'error',
        encoding: encodingRef.current,
        initMessage: message,
        lastInitAt: new Date().toISOString(),
      });
      setError(message);
      return;
    }

    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const msg = event.data;
      if ('type' in msg && msg.type === 'worker-status') {
        if (msg.status.encoding === encodingRef.current) {
          setWorkerStatus(msg.status);
        }
        return;
      }

      // Ignore stale responses if the user already typed newer JSON
      if (msg.id !== requestIdRef.current) return;

      if (msg.ok && msg.result) {
        setError(null);
        setResult(msg.result);
        setIsEncodingUpdating(false);
      } else {
        setResult(null);
        setError(msg.error ?? 'Failed to analyze JSON');
        setIsEncodingUpdating(false);
      }
    };

    worker.onerror = (event) => {
      const message = event.message || 'The Web Worker encountered an error.';
      setWorkerStatus({
        status: 'error',
        encoding: encodingRef.current,
        initMessage: message,
        lastInitAt: new Date().toISOString(),
      });
      setError(message);
      setIsEncodingUpdating(false);
    };

    worker.onmessageerror = () => {
      const message = 'The Web Worker response could not be read.';
      setWorkerStatus({
        status: 'error',
        encoding: encodingRef.current,
        initMessage: message,
        lastInitAt: new Date().toISOString(),
      });
      setError(message);
      setIsEncodingUpdating(false);
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  // Debounce JSON edits by 150ms so typing stays smooth
  useEffect(() => {
    if (validation.outerError) {
      requestIdRef.current += 1;
      return;
    }

    const timer = window.setTimeout(() => {
      const id = ++requestIdRef.current;
      setError(null);
      workerRef.current?.postMessage({ id, rawJson, encoding, payloadMode });
    }, 150);

    return () => window.clearTimeout(timer);
  }, [rawJson, encoding, payloadMode, validation]);

  const displayResult = validation.outerError ? null : result;
  const visibleFindings =
    displayResult?.lintFindings.filter(
      (finding) => finding.rule !== 'formatting.whitespace-bloat'
    ) ?? [];

  return (
    <main className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <div className="mx-auto w-full max-w-[1360px] space-y-6 px-[34px] pb-8 max-[660px]:px-[14px] max-[660px]:pb-6">
        <header>
          <div className="flex min-h-[68px] items-center justify-between gap-4 border-b border-slate-200">
            <a
              href="/"
              aria-label="Agent DevTools home"
              className="inline-flex items-center gap-[11px] text-[13px] font-semibold text-slate-900 no-underline"
            >
              <span className="grid size-[30px] shrink-0 place-items-center rounded-[9px] border border-slate-300 bg-white font-mono text-xs text-sky-700">
                {'{ }'}
              </span>
              <span>
                Agent DevTools <span className="px-1 text-slate-400">/</span> MCP Payload Inspector
              </span>
            </a>
            <a
              href="/learn/schema-inspection/"
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-600 no-underline hover:bg-slate-100 hover:text-slate-900"
            >
              Learn
            </a>
          </div>

          <div className="pb-0 pt-8">
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <p className="m-0 text-[11px] font-bold tracking-[0.14em] text-slate-500">
                MCP SCHEMA &amp; PAYLOAD INSPECTOR
              </p>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-green-200 bg-green-50 px-2 py-1 text-[11px] text-green-800">
                <span className="size-1.5 rounded-full bg-green-500" aria-hidden="true" />
                Local-only · Zero uploads · CSP strict
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-5">
              <h1 className="m-0 text-[clamp(25px,3vw,34px)] font-semibold tracking-[-0.045em] text-slate-900">
                MCP Payload Inspector
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <span className="sr-only" role="status" aria-live="polite">
                  Local tokenizer worker {workerStatus.status}
                  {workerStatus.status === 'error' ? `: ${workerStatus.initMessage}` : ''}
                </span>
                <select
                  aria-label="Tokenizer encoding"
                  value={encoding}
                  onChange={(event) =>
                    handleEncodingChange(event.target.value as TokenizerEncodingId)
                  }
                  className="min-h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  <option value="claude">claude (est.)</option>
                  <option value="o200k_base">o200k_base (est.)</option>
                  <option value="cl100k_base">cl100k_base (est.)</option>
                </select>
                {isEncodingUpdating && !validation.outerError && (
                  <span
                    role="status"
                    className="rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800"
                  >
                    Initializing…
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    handlePayloadModeChange('definitions');
                    handleRawJsonChange(SAMPLE_MCP_TOOLS_LIST);
                  }}
                  className="min-h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 hover:bg-slate-100"
                >
                  Load Sample
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handlePayloadModeChange('runtime');
                    handleRawJsonChange(SAMPLE_MCP_TOOL_CALL_RESULT);
                  }}
                  className="min-h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 hover:bg-slate-100"
                >
                  Load Runtime Sample
                </button>
              </div>
            </div>

            <p className="mb-0 mt-2 text-sm text-slate-600">
              Inspect structure and formatting locally; payloads are never uploaded.
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <section className="self-start space-y-4 lg:sticky lg:top-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="payload-editor"
                  className="text-xs uppercase tracking-wider text-slate-700"
                >
                  Paste MCP tool definitions or a tools/call response
                </label>
                {displayResult && (
                  <span className="text-xs text-slate-600">
                    {displayResult.mode === 'runtime' ? 'Runtime' : 'Definitions'} ·{' '}
                    {displayResult.format}
                  </span>
                )}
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

              {errorHint && (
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

            <div className="dark-minifier-preview">
              <MinifierDiff
                rawJson={rawJson}
                onApplyMinified={handleRawJsonChange}
                verifiedOuterWhitespaceDelta={displayResult?.verifiedOuterWhitespaceDelta}
                tokenizerEncoding={displayResult?.encoding}
              />
            </div>
          </section>

          <section className="space-y-4" aria-label="Inspection results">
            {displayResult && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <StatCard
                    label="Est. Tokens"
                    value={displayResult.totalTokens.toLocaleString()}
                    detail={`Approximate · ${displayResult.encoding}`}
                    subtle
                  />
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
                    <span className="text-xs text-slate-500">Deterministic · local</span>
                  </div>
                  {visibleFindings.length === 0 ? (
                    <p className="m-0 text-sm text-slate-600">
                      No structural findings detected.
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
  detail,
  subtle = false,
}: {
  label: string;
  value: string;
  detail?: string;
  subtle?: boolean;
}) {
  return (
    <div className="rounded border border-slate-200 bg-white p-3 shadow-xs">
      <div className="text-xs text-slate-600">{label}</div>
      <div className={`font-medium ${subtle ? 'text-lg text-slate-700' : 'text-xl text-slate-900'}`}>
        {value}
      </div>
      {detail && <div className="text-xs text-slate-500">{detail}</div>}
    </div>
  );
}

export default App;

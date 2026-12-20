import { useEffect, useMemo, useRef, useState } from 'react';
import TokenizerWorker from './workers/tokenizer.worker?worker';
import {
  SAMPLE_MCP_TOOL_CALL_RESULT,
  SAMPLE_MCP_TOOLS_LIST,
} from './data/sampleMcpPayload';
import { MinifierDiff } from './components/MinifierDiff';
import { CostActionPlan } from './components/CostActionPlan';
import { CategoryAttributionBar } from './components/CategoryAttributionBar';
import { DualCostComparisonCard } from './components/DualCostComparisonCard';
import { formatJsonErrorHint } from './utils/jsonErrorHint';
import { validateMcpPayload } from './utils/validateMcpPayload';
import {
  computeDualCost,
  computeSimulatedTokens,
  isDescriptionField,
  type RuntimeRowCap,
  type SimulationAction,
} from './utils/costModel';

import type {
  AnalysisResult,
  PayloadMode,
  PricingPreset,
  TokenizerEncodingId,
  WorkerInitializationStatus,
  WorkerMessage,
} from './types/payload';

const DEFAULT_PRICING_PRESETS: PricingPreset[] = [
  {
    id: 'opus-class',
    label: 'Opus-class ($15 / 1M)',
    uncachedPerMillion: 15,
    cacheWritePerMillion: 18.75,
    cacheReadPerMillion: 1.5,
    cacheHitRatio: 0.85,
  },
  {
    id: 'sonnet-class',
    label: 'Sonnet-class ($3 / 1M)',
    uncachedPerMillion: 3,
    cacheWritePerMillion: 3.75,
    cacheReadPerMillion: 0.3,
    cacheHitRatio: 0.85,
  },
];

const WORKDAYS_PER_MONTH = 22;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatUsd(value: number): string {
  if (value >= 1000) {
    return `$${value.toLocaleString(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`;
  }
  return `$${value.toFixed(2)}`;
}

export function App() {
  const [rawJson, setRawJson] = useState(SAMPLE_MCP_TOOLS_LIST);
  const rawJsonRef = useRef(rawJson);
  rawJsonRef.current = rawJson;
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
  const validation = useMemo(() => validateMcpPayload(rawJson), [rawJson]);
  const errorHint =
    validation.outerError ??
    (error ? formatJsonErrorHint(error, rawJson) : null);
  const errorDetail = validation.outerError
    ? validation.rawErrorMessage
    : error;
  const [selectedTool, setSelectedTool] = useState<string | null>(null);
  const [fieldSimulations, setFieldSimulations] = useState<
    Map<string, SimulationAction>
  >(
    () => new Map()
  );
  const [runtimeCappedRows, setRuntimeCappedRows] = useState<number | null>(null);
  const [verifiedTokenSavings, setVerifiedTokenSavings] = useState(0);

  const workerRef = useRef<Worker | null>(null);
  const encodingRef = useRef<TokenizerEncodingId>('claude');
  const requestIdRef = useRef(0);
  const activeRequestRef = useRef<{ id: number; rawJson: string } | null>(null);
  const analyzedPayloadRef = useRef<{
    rawJson: string;
    result: AnalysisResult;
  } | null>(null);
  const pendingSafeApplyRef = useRef<{
    targetRawJson: string;
    baselineTokens: number;
    encoding: AnalysisResult['encoding'];
  } | null>(null);
  const deepDiveRef = useRef<HTMLDetailsElement>(null);

  const [presets, setPresets] = useState<PricingPreset[]>(DEFAULT_PRICING_PRESETS);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    DEFAULT_PRICING_PRESETS[0].id
  );
  const [requestsPerDevPerDay, setRequestsPerDevPerDay] = useState<number>(200);
  const [developersCount, setDevelopersCount] = useState<number>(10);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) ?? presets[0],
    [presets, selectedPresetId]
  );

  const dualCostEstimate = useMemo(() => {
    if (!result || !activePreset) return null;
    return computeDualCost(
      result.totalTokens,
      developersCount,
      requestsPerDevPerDay,
      WORKDAYS_PER_MONTH,
      activePreset
    );
  }, [result, activePreset, developersCount, requestsPerDevPerDay]);

  const minifiedModelTokens = result
    ? Math.max(0, result.totalTokens - result.verifiedOuterWhitespaceDelta)
    : 0;
  const minifiedCostEstimate = useMemo(() => {
    if (!result || !activePreset) return null;
    return computeDualCost(
      minifiedModelTokens,
      developersCount,
      requestsPerDevPerDay,
      WORKDAYS_PER_MONTH,
      activePreset
    );
  }, [
    result,
    minifiedModelTokens,
    activePreset,
    developersCount,
    requestsPerDevPerDay,
  ]);

  const runtimeRowArray =
    result?.mode === 'runtime'
      ? result.runtimeSummary?.largestUniformRowArray ?? null
      : null;
  const cappedRows =
    runtimeRowArray === null
      ? null
      : Math.min(
          runtimeRowArray.totalRows,
          runtimeCappedRows ?? runtimeRowArray.totalRows
        );
  const runtimeRowCap: RuntimeRowCap | null =
    runtimeRowArray && cappedRows !== null
      ? {
          arrayPath: runtimeRowArray.path,
          totalRows: runtimeRowArray.totalRows,
          cappedRows,
          estimatedArrayTokens: runtimeRowArray.estimatedArrayTokens,
        }
      : null;
  const allFields = result?.tools.flatMap((tool) => tool.fields) ?? [];
  const simulatedTokens = result
    ? computeSimulatedTokens({
        baseTokens: result.totalTokens,
        fields: allFields,
        fieldSimulations,
        runtimeRowCap,
      })
    : 0;
  const simulatedDeltaTokens = result
    ? Math.max(0, result.totalTokens - simulatedTokens)
    : 0;
  const simulationHasChanges =
    fieldSimulations.size > 0 ||
    (runtimeRowArray !== null &&
      cappedRows !== null &&
      cappedRows < runtimeRowArray.totalRows);
  const hasTrimmedDescriptions = Array.from(fieldSimulations.entries()).some(
    ([fieldPath, action]) =>
      action === 'trim_50' && isDescriptionField(fieldPath)
  );
  const whatIfActive =
    result !== null && simulationHasChanges && simulatedTokens < result.totalTokens;
  const simulatedToolTokens =
    result?.tools.map((tool) => {
      const toolRowCap =
        runtimeRowCap &&
        (runtimeRowCap.arrayPath === tool.name ||
          runtimeRowCap.arrayPath?.startsWith(`${tool.name}.`) ||
          runtimeRowCap.arrayPath?.startsWith(`${tool.name}[`))
          ? runtimeRowCap
          : null;
      return computeSimulatedTokens({
        baseTokens: tool.totalTokens,
        fields: tool.fields,
        fieldSimulations,
        runtimeRowCap: toolRowCap,
      });
    }) ?? [];
  const simulatedToolTotal = simulatedToolTokens.reduce(
    (sum, tokens) => sum + tokens,
    0
  );

  const simulatedCostEstimate = useMemo(() => {
    if (!result || !activePreset || simulatedTokens >= result.totalTokens) return null;
    return computeDualCost(
      simulatedTokens,
      developersCount,
      requestsPerDevPerDay,
      WORKDAYS_PER_MONTH,
      activePreset
    );
  }, [
    result,
    activePreset,
    simulatedTokens,
    developersCount,
    requestsPerDevPerDay,
  ]);

  const usesCachedPricing = (activePreset?.cacheHitRatio ?? 0) > 0;
  const activeCurrentMonthlyCost = dualCostEstimate
    ? usesCachedPricing
      ? dualCostEstimate.cachedMonthlyUsd
      : dualCostEstimate.noCacheMonthlyUsd
    : null;
  const activeSimulatedMonthlyCost = simulatedCostEstimate
    ? usesCachedPricing
      ? simulatedCostEstimate.cachedMonthlyUsd
      : simulatedCostEstimate.noCacheMonthlyUsd
    : null;
  const activeMonthlySavings =
    activeCurrentMonthlyCost !== null && activeSimulatedMonthlyCost !== null
      ? Math.max(0, activeCurrentMonthlyCost - activeSimulatedMonthlyCost)
      : null;
  const simulationActive =
    result !== null &&
    simulatedTokens < result.totalTokens &&
    simulatedCostEstimate !== null &&
    activeCurrentMonthlyCost !== null &&
    activeSimulatedMonthlyCost !== null;

  const resetSimulation = () => {
    setFieldSimulations(new Map());
    setRuntimeCappedRows(null);
  };

  const jumpToCostCard = () => {
    if (deepDiveRef.current) {
      deepDiveRef.current.open = true;
    }
    window.requestAnimationFrame(() => {
      document
        .getElementById('dual-cost-card')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const handleRawJsonChange = (nextRawJson: string) => {
    pendingSafeApplyRef.current = null;
    resetSimulation();
    setRawJson(nextRawJson);
  };

  const handleApplyMinified = (minifiedJson: string) => {
    const analyzedPayload = analyzedPayloadRef.current;
    const canMeasure =
      analyzedPayload?.rawJson === rawJson &&
      result !== null &&
      analyzedPayload.result === result &&
      analyzedPayload.result.encoding !== 'byte_estimator';
    pendingSafeApplyRef.current = canMeasure
      ? {
          targetRawJson: minifiedJson,
          baselineTokens: analyzedPayload.result.rawPayloadTokens,
          encoding: analyzedPayload.result.encoding,
        }
      : null;
    resetSimulation();
    setRawJson(minifiedJson);
  };

  const handlePayloadModeChange = (nextMode: PayloadMode) => {
    resetSimulation();
    setPayloadMode(nextMode);
  };

  const handleEncodingChange = (nextEncoding: TokenizerEncodingId) => {
    pendingSafeApplyRef.current = null;
    encodingRef.current = nextEncoding;
    setWorkerStatus({
      status: 'initializing',
      encoding: nextEncoding,
      initMessage: `Initializing ${nextEncoding} encoder.`,
      lastInitAt: null,
    });
    setEncoding(nextEncoding);
  };

  const toggleFieldSimulation = (path: string) => {
    setFieldSimulations((previous) => {
      const next = new Map(previous);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.set(path, isDescriptionField(path) ? 'trim_50' : 'drop');
      }
      return next;
    });
  };

  const handleChangeCacheHitRatio = (nextRatio: number) => {
    if (!activePreset) return;
    setPresets((prev) =>
      prev.map((preset) =>
        preset.id === activePreset.id
          ? { ...preset, cacheHitRatio: nextRatio }
          : preset
      )
    );
  };

  // Spin up the background Web Worker once when the page loads
  useEffect(() => {
    setWorkerStatus({
      status: 'initializing',
      encoding: encodingRef.current,
      initMessage: 'Waiting for initial worker response.',
      lastInitAt: null,
    });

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
        const activeRequest = activeRequestRef.current;
        if (
          activeRequest?.id === msg.id &&
          activeRequest.rawJson === rawJsonRef.current
        ) {
          analyzedPayloadRef.current = {
            rawJson: activeRequest.rawJson,
            result: msg.result,
          };
          const pendingApply = pendingSafeApplyRef.current;
          if (pendingApply?.targetRawJson === activeRequest.rawJson) {
            if (pendingApply.encoding === msg.result.encoding) {
              setVerifiedTokenSavings(
                Math.max(
                  0,
                  pendingApply.baselineTokens - msg.result.rawPayloadTokens
                )
              );
            }
            pendingSafeApplyRef.current = null;
          }
        }
      } else {
        setResult(null);
        setError(msg.error ?? 'Failed to analyze JSON');
        pendingSafeApplyRef.current = null;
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
      activeRequestRef.current = null;
      setResult(null);
      setError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      const id = ++requestIdRef.current;
      activeRequestRef.current = { id, rawJson };
      setError(null);
      workerRef.current?.postMessage({ id, rawJson, encoding, payloadMode });
    }, 150);

    return () => window.clearTimeout(timer);
  }, [rawJson, encoding, payloadMode, validation]);

  const activeTool =
    result?.tools.find((t) => t.name === selectedTool) ?? result?.tools[0] ?? null;

  return (
    <main
      className={`min-h-screen bg-slate-50 font-sans text-slate-900 ${
        simulationActive ? 'pb-28' : ''
      }`}
    >
      <div className="mx-auto w-full max-w-[1360px] space-y-6 px-[34px] pb-8 max-[660px]:px-[14px] max-[660px]:pb-6">
        <header>
          <div className="flex min-h-[68px] items-center border-b border-slate-200">
            <a
              href="/"
              aria-label="Agent DevTools home"
              className="inline-flex items-center gap-[11px] text-[13px] font-semibold text-slate-900 no-underline"
            >
              <span className="grid size-[30px] shrink-0 place-items-center rounded-[9px] border border-slate-300 bg-white font-mono text-xs text-sky-700">
                {'{ }'}
              </span>
              <span>
                Agent DevTools <span className="px-1 text-slate-400">/</span> MCP Debugger
              </span>
            </a>
          </div>

          <div className="pb-0 pt-8">
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <p className="m-0 text-[11px] font-bold tracking-[0.14em] text-slate-500">
                MCP PAYLOAD OPTIMIZER
              </p>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-green-200 bg-green-50 px-2 py-1 text-[11px] text-green-800">
                <span className="size-1.5 rounded-full bg-green-500" aria-hidden="true" />
                Local-only · Zero uploads · CSP strict
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-5">
              <h1 className="m-0 text-[clamp(25px,3vw,34px)] font-semibold tracking-[-0.045em] text-slate-900">
                LLM &amp; MCP Payload Optimizer
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <span className="sr-only" role="status" aria-live="polite">
                  Local tokenizer worker {workerStatus.status}
                  {workerStatus.status === 'error' ? `: ${workerStatus.initMessage}` : ''}
                </span>
                <select
                  aria-label="Tokenizer encoding"
                  value={encoding}
                  onChange={(e) =>
                    handleEncodingChange(e.target.value as TokenizerEncodingId)
                  }
                  className="min-h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  <option value="claude">claude (est.)</option>
                  <option value="o200k_base">o200k_base (est.)</option>
                  <option value="cl100k_base">cl100k_base (est.)</option>
                </select>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedTool(null);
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
                    setSelectedTool(null);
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
              Understand. Optimize. Validate. Save.
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Left column: JSON editor + Minifier/Diff */}
          <section className="space-y-4 self-start lg:sticky lg:top-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="payload-editor"
                  className="text-xs uppercase tracking-wider text-slate-700"
                >
                  Paste MCP tool definitions or a tools/call response
                </label>
                {result && (
                  <span className="text-xs text-slate-600">
                    {result.mode === 'runtime' ? 'Runtime' : 'Definitions'} ·{' '}
                    {result.format}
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
                {result?.runtimeSummary && (
                  <span className="text-xs text-slate-600">
                    {result.runtimeSummary.contentItemCount} content items ·{' '}
                    {result.runtimeSummary.repeatedRowArrays} repeated-row arrays ·{' '}
                    {result.runtimeSummary.inlineBlobCount} inline blobs · ~
                    {result.runtimeSummary.estimatedPaginationSavingsTokens.toLocaleString()}{' '}
                    pagination tokens
                  </span>
                )}
              </div>

              <textarea
                id="payload-editor"
                value={rawJson}
                onChange={(e) => handleRawJsonChange(e.target.value)}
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
                onApplyMinified={handleApplyMinified}
                verifiedOuterWhitespaceDelta={
                  result?.verifiedOuterWhitespaceDelta
                }
                tokenizerEncoding={result?.encoding}
              />
            </div>
          </section>

          {/* Right column: KPIs, prioritized fixes, and diagnostics */}
          <section className="space-y-4">
            {result && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded border border-slate-200 bg-white p-3 shadow-xs">
                    <div className="text-xs text-slate-600">Est. Tokens</div>
                    <div className="text-xl font-semibold">
                      {result.totalTokens.toLocaleString()}
                    </div>
                    {result.whitespaceSavingsTokens > 0 && (
                      <div className="text-xs text-emerald-700">
                        -{result.whitespaceSavingsTokens.toLocaleString()} outer JSON tok{' '}
                        {result.encoding === 'byte_estimator'
                          ? 'estimated'
                          : 'measured'}
                      </div>
                    )}
                  </div>

                  <div className="rounded border border-slate-200 bg-white p-3 shadow-xs">
                    <div className="text-xs text-slate-600">
                      {result.mode === 'runtime' ? 'Payload Parts' : 'Tools'}
                    </div>
                    <div className="text-xl font-semibold">{result.toolCount}</div>
                  </div>

                  <div className="rounded border border-slate-200 bg-white p-3 shadow-xs">
                    <div className="text-xs text-slate-600">Payload Size</div>
                    <div className="text-xl font-semibold">
                      {formatBytes(result.totalBytes)}
                    </div>
                  </div>

                </div>

                {activePreset && (
                  <CostActionPlan
                    result={result}
                    preset={activePreset}
                    requestsPerDevPerDay={requestsPerDevPerDay}
                    developersCount={developersCount}
                    cacheHitRatio={activePreset.cacheHitRatio * 100}
                    useCachedPricing={activePreset.cacheHitRatio > 0}
                    verifiedTokenSavings={verifiedTokenSavings}
                  />
                )}

                <details
                  ref={deepDiveRef}
                  className="group rounded border border-slate-200 bg-white shadow-xs"
                >
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded p-3 text-xs font-semibold text-slate-900 hover:bg-slate-50">
                    <span>Deep Dive Diagnostics</span>
                    <span className="flex items-center gap-2">
                      <span className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-normal text-slate-600">
                        Cost · Attribution · Simulator
                      </span>
                      <span
                        aria-hidden="true"
                        className="text-sm text-slate-600 transition-transform group-open:rotate-180"
                      >
                        ⌄
                      </span>
                    </span>
                  </summary>
                  <div className="space-y-4 border-t border-slate-200 p-3">
                    {result.categoryBreakdown && (
                      <CategoryAttributionBar
                        breakdown={result.categoryBreakdown}
                        totalTokens={result.totalTokens}
                      />
                    )}

                    {dualCostEstimate && activePreset && (
                      <div id="dual-cost-card" className="space-y-2.5">
                        <div className="grid grid-cols-1 gap-2.5 rounded border border-slate-200 bg-white p-3 shadow-xs sm:grid-cols-3">
                          <label className="space-y-1">
                            <span className="block text-xs uppercase tracking-wider text-slate-700">
                              Model Preset
                            </span>
                            <select
                              value={activePreset.id}
                              onChange={(e) => setSelectedPresetId(e.target.value)}
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                            >
                              {presets.map((preset) => (
                                <option key={preset.id} value={preset.id}>
                                  {preset.label}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="space-y-1">
                            <span className="block text-xs uppercase tracking-wider text-slate-700">
                              Requests / Dev / Day
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={requestsPerDevPerDay}
                              onChange={(e) =>
                                setRequestsPerDevPerDay(
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                            />
                          </label>

                          <label className="space-y-1">
                            <span className="block text-xs uppercase tracking-wider text-slate-700">
                              Developers / Seats
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={developersCount}
                              onChange={(e) =>
                                setDevelopersCount(
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                            />
                          </label>
                        </div>

                        <DualCostComparisonCard
                          estimate={dualCostEstimate}
                          preset={activePreset}
                          onChangeCacheHitRatio={handleChangeCacheHitRatio}
                          tokensPerRequest={result.totalTokens}
                          optimizedTokensPerRequest={
                            whatIfActive ? simulatedTokens : minifiedModelTokens
                          }
                          optimizedEstimate={
                            whatIfActive
                              ? simulatedCostEstimate
                              : minifiedCostEstimate
                          }
                          comparisonLabel={whatIfActive ? 'What-if' : 'Post-opt'}
                        />
                      </div>
                    )}

                {/* Tool Ranking */}
                <div className="divide-y divide-slate-200 rounded border border-slate-200 bg-white shadow-xs">
                  {result.tools.map((tool, index) => {
                    const isSelected = activeTool?.name === tool.name;
                    const simulatedToolTokenCount =
                      simulatedToolTokens[index] ?? tool.totalTokens;
                    const simulatedSharePct =
                      simulatedToolTotal > 0
                        ? Math.round(
                            (simulatedToolTokenCount / simulatedToolTotal) * 1000
                          ) / 10
                        : 0;
                    const displaySharePct = whatIfActive
                      ? simulatedSharePct
                      : tool.sharePct;
                    const toolTokensChanged =
                      whatIfActive &&
                      simulatedToolTokenCount < tool.totalTokens;
                    return (
                      <button
                        key={`${tool.name}-${index}`}
                        type="button"
                        onClick={() => setSelectedTool(tool.name)}
                        className={`w-full text-left px-4 py-3 transition-colors ${
                          isSelected ? 'bg-sky-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="text-slate-900">
                            {tool.name}
                          </span>
                          <span className="shrink-0 text-xs text-slate-700">
                            {whatIfActive ? (
                              <>
                                {tool.totalTokens} → {simulatedToolTokenCount} tok (
                                {displaySharePct}%)
                              </>
                            ) : (
                              <>
                                {tool.totalTokens} tok ({tool.sharePct}%) · desc{' '}
                                {tool.descriptionTokens} / schema {tool.schemaTokens} /
                                overhead {tool.overheadTokens}
                              </>
                            )}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded bg-slate-100">
                          <div
                            className={`h-full ${
                              toolTokensChanged
                                ? 'bg-violet-400'
                                : 'bg-sky-500/80'
                            }`}
                            style={{ width: `${Math.min(100, displaySharePct)}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Field Drill-Down */}
                {activeTool && (
                  <div className="space-y-2.5 rounded border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs uppercase tracking-wider text-slate-700">
                        Top Fields —{' '}
                        <span className="normal-case text-slate-900">
                          {activeTool.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {simulationHasChanges && (
                          <span className="rounded border border-violet-200 bg-violet-50 px-2 py-1 text-xs text-violet-900">
                            What-if:{' '}
                            <span className="font-mono">
                              -{simulatedDeltaTokens.toLocaleString()} tok
                            </span>
                            {simulationActive && activeMonthlySavings !== null && (
                              <>
                                {' · '}Save {formatUsd(activeMonthlySavings)}/mo (
                                {usesCachedPricing ? 'cached' : 'uncached'})
                              </>
                            )}
                          </span>
                        )}
                        {simulationActive && (
                          <button
                            type="button"
                            onClick={jumpToCostCard}
                            className="rounded border border-violet-300 px-2 py-1 text-sm text-violet-800 hover:bg-violet-50"
                          >
                            View Cost Card ↑
                          </button>
                        )}
                        {simulationHasChanges && (
                          <button
                            type="button"
                            onClick={resetSimulation}
                            className="rounded border border-slate-300 px-2 py-1 text-sm text-slate-700 hover:bg-slate-100"
                          >
                            Reset simulation
                          </button>
                        )}
                      </div>
                    </div>

                    {hasTrimmedDescriptions && (
                      <p
                        role="status"
                        className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900"
                      >
                        Verify tool-selection accuracy before cutting descriptions.
                      </p>
                    )}

                    {runtimeRowArray && cappedRows !== null && (
                      <label className="block space-y-1 rounded border border-slate-200 bg-slate-50 p-2">
                        <span className="flex justify-between text-xs text-slate-700">
                          <span>Row Cap</span>
                          <span>
                            {cappedRows} / {runtimeRowArray.totalRows} rows
                          </span>
                        </span>
                        <input
                          aria-label="Runtime row cap"
                          type="range"
                          min={1}
                          max={runtimeRowArray.totalRows}
                          step={1}
                          value={cappedRows}
                          onChange={(event) =>
                            setRuntimeCappedRows(Number(event.target.value))
                          }
                          className="w-full accent-violet-400"
                        />
                      </label>
                    )}

                    <ul className="space-y-1.5 text-xs">
                      {activeTool.fields
                        .slice(0, 10)
                        .map((field, index) => {
                          const isDescription = isDescriptionField(field.path);
                          const fieldAction = fieldSimulations.get(field.path);
                          const expectedFieldSavings = isDescription
                            ? Math.round(field.tokens * 0.5)
                            : field.tokens;
                          let fieldMonthlySavings: number | null = null;
                          if (activePreset) {
                            const fieldEstimate = computeDualCost(
                              expectedFieldSavings,
                              developersCount,
                              requestsPerDevPerDay,
                              WORKDAYS_PER_MONTH,
                              activePreset
                            );
                            fieldMonthlySavings = usesCachedPricing
                              ? fieldEstimate.cachedMonthlyUsd
                              : fieldEstimate.noCacheMonthlyUsd;
                          }

                          return (
                            <li
                              key={`${field.path}-${index}`}
                              className="flex items-center justify-between gap-3 text-slate-700"
                            >
                              <span
                                className="min-w-0 flex-1 truncate font-mono"
                                title={field.path}
                              >
                                {field.path}
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1.5 text-slate-700">
                                <span>{field.tokens} tok</span>
                                {fieldMonthlySavings !== null && (
                                  <>
                                    {' · '}
                                    {isDescription && 'Trim saves '}
                                    ~{formatUsd(fieldMonthlySavings)}/mo
                                  </>
                                )}
                                {fieldAction === 'trim_50' && (
                                  <span className="rounded border border-violet-200 bg-violet-50 px-1 font-mono text-xs text-violet-900">
                                    -{expectedFieldSavings} tok
                                  </span>
                                )}
                              </span>
                              <button
                                type="button"
                                aria-pressed={fieldAction !== undefined}
                                aria-label={`${
                                  fieldAction
                                    ? 'Restore'
                                    : isDescription
                                      ? 'Trim 50%'
                                      : 'Simulate Drop'
                                } ${field.path}`}
                                onClick={() => toggleFieldSimulation(field.path)}
                                className={`shrink-0 rounded border px-2 py-1 text-sm ${
                                  fieldAction
                                    ? 'border-violet-300 bg-violet-50 text-violet-900'
                                    : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                {fieldAction
                                  ? 'Restore'
                                  : isDescription
                                    ? 'Trim 50%'
                                    : 'Simulate Drop'}
                              </button>
                            </li>
                          );
                        })}
                    </ul>
                  </div>
                )}
                  </div>
                </details>
              </>
            )}
          </section>
        </div>
      </div>
      {simulationActive &&
        activeCurrentMonthlyCost !== null &&
        activeSimulatedMonthlyCost !== null &&
        activeMonthlySavings !== null && (
          <div className="fixed bottom-4 left-1/2 z-40 w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 rounded-xl border border-violet-200 bg-white p-3 shadow-xl shadow-slate-900/15 backdrop-blur">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-violet-900">
                  Simulation active: -{simulatedDeltaTokens.toLocaleString()} tok/turn
                </div>
                <div className="mt-0.5 text-xs text-slate-700">
                  {formatUsd(activeCurrentMonthlyCost)} →{' '}
                  {formatUsd(activeSimulatedMonthlyCost)}/mo (Save{' '}
                  {formatUsd(activeMonthlySavings)}/mo ·{' '}
                  {usesCachedPricing ? 'cached' : 'uncached'})
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={jumpToCostCard}
                  className="rounded border border-violet-300 px-2.5 py-1.5 text-xs text-violet-900 hover:bg-violet-50"
                >
                  Jump to Cost ↑
                </button>
                <button
                  type="button"
                  onClick={resetSimulation}
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100"
                >
                  Reset
                </button>
              </div>
            </div>
          </div>
        )}
    </main>
  );
}

export default App;

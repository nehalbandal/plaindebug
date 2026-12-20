import type { DualCostEstimate, PricingPreset } from '../types/payload';

interface DualCostComparisonCardProps {
  estimate: DualCostEstimate;
  preset: PricingPreset;
  onChangeCacheHitRatio?: (nextRatio: number) => void;
  tokensPerRequest: number;
  optimizedTokensPerRequest?: number;
  optimizedEstimate?: DualCostEstimate | null;
  comparisonLabel?: string;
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

function formatSavingsUsd(savings: number): string {
  return savings >= 0
    ? `Save ${formatUsd(savings)}/mo`
    : `${formatUsd(Math.abs(savings))}/mo higher`;
}

export function DualCostComparisonCard({
  estimate,
  preset,
  onChangeCacheHitRatio,
  tokensPerRequest,
  optimizedTokensPerRequest,
  optimizedEstimate,
  comparisonLabel = 'Post-opt',
}: DualCostComparisonCardProps) {
  const hitRatioPct = Math.round(estimate.cacheHitRatio * 100);
  const missRatioPct = 100 - hitRatioPct;
  const effectiveCachedPct =
    preset.uncachedPerMillion > 0
      ? (estimate.effectiveCachedPerMillion / preset.uncachedPerMillion) * 100
      : 0;
  const hasTokenSavings =
    typeof optimizedTokensPerRequest === 'number' &&
    optimizedTokensPerRequest < tokensPerRequest;

  const noCacheSavingsUsd = optimizedEstimate
    ? estimate.noCacheMonthlyUsd - optimizedEstimate.noCacheMonthlyUsd
    : 0;
  const cachedSavingsUsd = optimizedEstimate
    ? estimate.cachedMonthlyUsd - optimizedEstimate.cachedMonthlyUsd
    : 0;

  return (
    <div className="space-y-3 rounded border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs uppercase tracking-wider text-slate-700">
            Dual Cost Comparison (No Cache vs. Cached)
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            {estimate.formulaSummary}
          </p>
        </div>
        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
          {preset.label}
        </span>
      </div>

      {/* Side-by-side scenarios */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* No Caching */}
        <div className="space-y-1.5 rounded border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-700">No Caching</span>
            <span className="text-xs text-slate-600">
              ${preset.uncachedPerMillion}/1M
            </span>
          </div>
          <div className="text-2xl text-slate-900">
            {formatUsd(estimate.noCacheMonthlyUsd)}
            <span className="text-xs font-normal text-slate-600">/mo</span>
          </div>
          {optimizedEstimate && hasTokenSavings && (
            <div className="text-xs text-emerald-800">
              {comparisonLabel}: {formatUsd(optimizedEstimate.noCacheMonthlyUsd)}/mo ·{' '}
              {formatSavingsUsd(noCacheSavingsUsd)}
            </div>
          )}
        </div>

        {/* With Caching */}
        <div className="space-y-1.5 rounded border border-sky-200 bg-sky-50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-sky-900">With Caching</span>
            <span
              className={`text-xs ${
                estimate.cacheSavingsPct >= 0
                  ? 'text-emerald-800'
                  : 'text-amber-900'
              }`}
            >
              {estimate.cacheSavingsPct >= 0
                ? `Save ${estimate.cacheSavingsPct}% vs uncached`
                : `${Math.abs(estimate.cacheSavingsPct)}% higher vs uncached`}
            </span>
          </div>
          <div className="text-2xl text-slate-900">
            {formatUsd(estimate.cachedMonthlyUsd)}
            <span className="text-xs font-normal text-slate-600">/mo</span>
          </div>
          <div className="text-xs text-slate-700">
            Read ${preset.cacheReadPerMillion}/1M · Write $
            {preset.cacheWritePerMillion}/1M · Hit {hitRatioPct}%
          </div>
          {optimizedEstimate && hasTokenSavings && (
            <div className="text-xs text-emerald-800">
              {comparisonLabel}: {formatUsd(optimizedEstimate.cachedMonthlyUsd)}/mo ·{' '}
              {formatSavingsUsd(cachedSavingsUsd)}
            </div>
          )}
        </div>
      </div>

      {/* Optional live hit-ratio slider */}
      {onChangeCacheHitRatio && (
        <>
          <div className="flex items-center gap-3 pt-1">
            <label
              htmlFor="cache-hit-ratio"
              className="shrink-0 text-xs text-slate-700"
            >
              Cache hit ratio: {hitRatioPct}%
            </label>
            <input
              id="cache-hit-ratio"
              type="range"
              min={0}
              max={95}
              step={5}
              value={hitRatioPct}
              onChange={(e) =>
                onChangeCacheHitRatio(Number(e.target.value) / 100)
              }
              className="w-full accent-sky-400"
            />
          </div>
          <p className="text-xs text-slate-600">
            This estimates how often repeated prompt prefixes and schemas hit
            the prompt cache.
          </p>
        </>
      )}

      <p className="text-xs text-slate-600">
        Cached input rate: {hitRatioPct}% × ${preset.cacheReadPerMillion}/1M read +{' '}
        {missRatioPct}% × ${preset.cacheWritePerMillion}/1M write = $
        {estimate.effectiveCachedPerMillion.toFixed(2)}/1M (
        {effectiveCachedPct.toFixed(1)}% of ${preset.uncachedPerMillion}/1M base).
        Every miss is modeled at the write rate; TTL expiry and repeated writes
        are not modeled.
      </p>
      <p className="text-xs text-slate-600">
        Savings apply only if the provider caches this optimized portion (for
        example, stable tool schemas); actual billing and cache eligibility vary.
      </p>
    </div>
  );
}

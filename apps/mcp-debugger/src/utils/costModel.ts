import type {
  DualCostEstimate,
  FieldBreakdown,
  PricingPreset,
} from "../types/payload";

export interface RuntimeRowCap {
  arrayPath?: string;
  totalRows: number;
  cappedRows: number;
  estimatedArrayTokens: number;
}

export type SimulationAction = 'drop' | 'trim_50';

interface SimulatedTokenParams {
  baseTokens: number;
  fields: FieldBreakdown[];
  fieldSimulations: ReadonlyMap<string, SimulationAction>;
  runtimeRowCap?: RuntimeRowCap | null;
}

export function isDescriptionField(fieldPath: string): boolean {
  const normalizedPath = fieldPath.toLowerCase();
  return normalizedPath === 'description' || normalizedPath.endsWith('.description');
}

export function computeSimulatedTokens({
  baseTokens,
  fields,
  fieldSimulations,
  runtimeRowCap,
}: SimulatedTokenParams): number {
  const base = Number.isFinite(baseTokens) ? Math.max(0, baseTokens) : 0;

  const getFieldSavings = (field: FieldBreakdown): number => {
    const fieldTokens = Number.isFinite(field.tokens)
      ? Math.max(0, field.tokens)
      : 0;
    const action = fieldSimulations.get(field.path);
    if (action === 'drop') return fieldTokens;
    if (action === 'trim_50') return Math.round(fieldTokens * 0.5);
    return 0;
  };

  let totalFieldSavings = 0;
  if (runtimeRowCap) {
    const totalRows = Number.isFinite(runtimeRowCap.totalRows)
      ? Math.max(0, Math.floor(runtimeRowCap.totalRows))
      : 0;
    const cappedRows = Number.isFinite(runtimeRowCap.cappedRows)
      ? Math.min(totalRows, Math.max(0, Math.floor(runtimeRowCap.cappedRows)))
      : totalRows;
    const removedRows = totalRows - cappedRows;
    const arrayTokens = Number.isFinite(runtimeRowCap.estimatedArrayTokens)
      ? Math.max(0, runtimeRowCap.estimatedArrayTokens)
      : 0;
    const rowCapSavings =
      totalRows > 0 ? Math.round((arrayTokens * removedRows) / totalRows) : 0;
    const arrayPath = runtimeRowCap.arrayPath;

    totalFieldSavings = fields.reduce((sum, field) => {
      const fieldSavings = getFieldSavings(field);
      if (fieldSavings === 0) return sum;

      if (arrayPath && field.path.startsWith(`${arrayPath}[`)) {
        const rowIndex = Number(field.path.slice(arrayPath.length + 1).match(/^\d+/)?.[0]);
        if (Number.isFinite(rowIndex) && rowIndex >= cappedRows) return sum;
      }

      return sum + fieldSavings;
    }, 0);

    return Math.max(0, base - totalFieldSavings - rowCapSavings);
  }

  totalFieldSavings = fields.reduce(
    (sum, field) => sum + getFieldSavings(field),
    0
  );
  return Math.max(0, base - totalFieldSavings);
}

export function computeDualCost(
  tokensPerRequest: number,
  devs: number,
  reqPerDay: number,
  workdaysPerMonth: number,
  preset: PricingPreset
): DualCostEstimate {
  const monthlyRequests = Math.max(0, devs) * Math.max(0, reqPerDay) * Math.max(0, workdaysPerMonth);
  const totalMonthlyTokens = Math.max(0, tokensPerRequest) * monthlyRequests;

  const noCacheMonthlyUsd = (totalMonthlyTokens / 1_000_000) * preset.uncachedPerMillion;

  const cacheHitRatio = Math.min(1, Math.max(0, preset.cacheHitRatio));
  const hitTokens = totalMonthlyTokens * cacheHitRatio;
  const missTokens = totalMonthlyTokens - hitTokens;
  const cachedReadMonthlyUsd =
    (hitTokens / 1_000_000) * preset.cacheReadPerMillion;
  const cachedWriteMonthlyUsd =
    (missTokens / 1_000_000) * preset.cacheWritePerMillion;
  const cachedMonthlyUsd = cachedReadMonthlyUsd + cachedWriteMonthlyUsd;
  const effectiveCachedPerMillion =
    cacheHitRatio * preset.cacheReadPerMillion +
    (1 - cacheHitRatio) * preset.cacheWritePerMillion;

  const cacheSavingsUsd = noCacheMonthlyUsd - cachedMonthlyUsd;
  const cacheSavingsPct =
    noCacheMonthlyUsd > 0 ? Math.round((cacheSavingsUsd / noCacheMonthlyUsd) * 1000) / 10 : 0;

  return {
    monthlyRequests,
    totalMonthlyTokens,
    cacheHitRatio,
    noCacheMonthlyUsd,
    cachedMonthlyUsd,
    cachedReadMonthlyUsd,
    cachedWriteMonthlyUsd,
    effectiveCachedPerMillion,
    cacheSavingsUsd,
    cacheSavingsPct,
    formulaSummary: `${tokensPerRequest.toLocaleString()} tok × ${monthlyRequests.toLocaleString()} req/mo = ${(totalMonthlyTokens / 1_000_000).toFixed(2)}M tok`,
  };
}
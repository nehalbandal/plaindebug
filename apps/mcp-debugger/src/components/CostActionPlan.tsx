import { useEffect, useId, useRef, useState } from 'react';
import type {
    ActionableFixSpec,
    FixEffortTier,
    AnalysisResult,
    LintFinding,
    PricingPreset,
} from '../types/payload';
import { computeDualCost } from '../utils/costModel';
import {
    buildFixSpec,
    buildOptimizationPrompt,
    hasOverlappingTargets,
} from '../utils/fixSpecs';

const WORKDAYS_PER_MONTH = 22;

type EffortFilter = 'all' | FixEffortTier;

const effortFilters: { value: EffortFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'zero_risk', label: 'Semantics-preserving' },
    { value: 'schema_pr', label: 'Schema PR' },
    { value: 'contract_change', label: 'Contract change' },
];

const effortClasses: Record<FixEffortTier, string> = {
    zero_risk: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    schema_pr: 'border-sky-200 bg-sky-50 text-sky-800',
    contract_change: 'border-amber-200 bg-amber-50 text-amber-900',
};

function formatUsd(value: number): string {
    if (value === 0) return '$0.00';
    if (value < 0.01) return '<$0.01';
    if (value < 1000) return `$${value.toFixed(2)}`;
    return `$${Math.round(value).toLocaleString()}`;
}

function copyTextFallback(text: string): void {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.setAttribute('readonly', '');
    textArea.style.position = 'fixed';
    textArea.style.opacity = '0';
    document.body.appendChild(textArea);

    let copied = false;
    try {
        textArea.select();
        copied = document.execCommand('copy');
    } finally {
        textArea.remove();
    }

    if (!copied) {
        throw new Error('Clipboard fallback did not copy the text.');
    }
}

async function copyToClipboard(text: string): Promise<void> {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return;
        } catch {
            copyTextFallback(text);
            return;
        }
    }

    copyTextFallback(text);
}

interface FixActionCardProps {
    item: ActionableFixSpec;
    selected: boolean;
    copyStatus: 'copied' | 'failed' | null;
    onToggleSelection: (id: string) => void;
    onCopy: (item: ActionableFixSpec) => void;
}

function FixActionCard({
    item,
    selected,
    copyStatus,
    onToggleSelection,
    onCopy,
}: FixActionCardProps) {
    const [detailsOpen, setDetailsOpen] = useState(false);
    const detailsId = useId();

    return (
        <li className="rounded border border-slate-200 bg-white px-3 py-2 shadow-xs">
            <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-2">
                    <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => onToggleSelection(item.id)}
                        aria-label={`Select ${item.title} optimization`}
                        className="mt-0.5 accent-sky-500"
                    />
                    <div className="min-w-0 space-y-1">
                        <span
                            className={`min-w-0 break-words font-semibold text-slate-900 ${
                                item.title.includes('.') ? 'font-mono' : 'font-sans'
                            }`}
                        >
                            {item.title}
                        </span>
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
                            <span
                                className={`rounded border px-1.5 py-0.5 ${effortClasses[item.effortTier]}`}
                            >
                                {item.effortLabel}
                            </span>
                            <span className="text-slate-600">
                                · {item.confidenceLabel}
                            </span>
                        </div>
                    </div>
                </div>

                <div className="whitespace-nowrap text-right">
                    <div className="text-sm font-semibold text-emerald-800">
                        Est. ~{formatUsd(item.monthlySavingsUsd)}/mo
                    </div>
                    <div className="whitespace-nowrap font-mono text-xs text-slate-700">
                        ~{item.estimatedTokensSaved} tok
                    </div>
                </div>
            </div>

            <p className="mt-2 pl-6 text-sm leading-snug text-slate-700">
                {item.summary}
            </p>

            <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
                <button
                    type="button"
                    aria-expanded={detailsOpen}
                    aria-controls={detailsId}
                    onClick={() => setDetailsOpen((open) => !open)}
                    className="text-xs text-sky-700 hover:text-sky-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                    {detailsOpen ? '▾ Details' : '▸ Details'}
                </button>
                <button
                    type="button"
                    onClick={() => onCopy(item)}
                    className="rounded border border-slate-300 px-2 py-1 font-mono text-xs text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                >
                    {copyStatus === 'copied'
                        ? 'Copied'
                        : copyStatus === 'failed'
                          ? 'Copy failed'
                          : 'Copy Spec'}
                </button>
            </div>

            <p
                id={detailsId}
                hidden={!detailsOpen}
                className="mt-2 rounded bg-slate-50 p-2 text-xs leading-relaxed text-slate-700"
            >
                {item.specText}
            </p>
        </li>
    );
}

interface CostActionPlanProps {
    result: AnalysisResult;
    preset: PricingPreset;
    requestsPerDevPerDay: number;
    developersCount: number;
    cacheHitRatio: number;
    useCachedPricing?: boolean;
    verifiedTokenSavings: number;
}

export function CostActionPlan({
    result,
    preset,
    requestsPerDevPerDay,
    developersCount,
    cacheHitRatio,
    useCachedPricing = true,
    verifiedTokenSavings,
}: CostActionPlanProps) {
    const [effortFilter, setEffortFilter] = useState<EffortFilter>('all');
    const [assumptionsOpen, setAssumptionsOpen] = useState(false);
    const assumptionsId = useId();
    const [selectionState, setSelectionState] = useState<{
        result: AnalysisResult | null;
        ids: Set<string>;
    }>({ result: null, ids: new Set() });
    const [copyFeedback, setCopyFeedback] = useState<{
        id: string;
        status: 'copied' | 'failed';
    } | null>(null);
    const copyFeedbackTimer = useRef<number | null>(null);

    useEffect(
        () => () => {
            if (copyFeedbackTimer.current !== null) {
                window.clearTimeout(copyFeedbackTimer.current);
            }
        },
        []
    );

    const estimateMonthlyCost = (tokens: number) => {
        const estimate = computeDualCost(
            tokens,
            developersCount,
            requestsPerDevPerDay,
            WORKDAYS_PER_MONTH,
            preset
        );
        return useCachedPricing
            ? estimate.cachedMonthlyUsd
            : estimate.noCacheMonthlyUsd;
    };

    const copySpec = async (item: ActionableFixSpec) => {
        try {
            await copyToClipboard(item.specText);
            setCopyFeedback({ id: item.id, status: 'copied' });
        } catch {
            setCopyFeedback({ id: item.id, status: 'failed' });
        }

        if (copyFeedbackTimer.current !== null) {
            window.clearTimeout(copyFeedbackTimer.current);
        }
        copyFeedbackTimer.current = window.setTimeout(
            () => setCopyFeedback(null),
            1500
        );
    };

    // Build prioritized action items from whitespace savings + lint findings
    const actions: ActionableFixSpec[] = [];

    if (result.whitespaceSavingsTokens > 0) {
        const tokensSaved = result.whitespaceSavingsTokens;
        actions.push({
            ...buildFixSpec({
                id: 'whitespace-minify',
                title: 'Minify pretty-printed JSON',
                rule: 'formatting.whitespace-bloat',
                target: 'whitespace',
                estimatedTokensSaved: tokensSaved,
                monthlySavingsUsd: estimateMonthlyCost(tokensSaved),
                isWhitespace: true,
                confidence:
                    result.encoding === 'byte_estimator' ? 'medium' : 'high',
            }),
        });
    }

    // Attribute overlapping estimates to the strongest finding while retaining every issue.
    const savingsOwnerByGroup = new Map<string, LintFinding>();
    const relevantFindings = result.lintFindings.filter((finding) =>
        result.mode === 'runtime'
            ? finding.rule.startsWith('runtime.')
            : !finding.rule.startsWith('runtime.')
    );
    for (const finding of relevantFindings) {
        const key =
            result.mode === 'runtime'
                ? `${finding.rule}:${finding.path ?? finding.id}`
                : finding.toolName ?? finding.id;
        const existing = savingsOwnerByGroup.get(key);
        if (
            !existing ||
            finding.estimatedTokenImpact > existing.estimatedTokenImpact
        ) {
            savingsOwnerByGroup.set(key, finding);
        }
    }

    for (const finding of relevantFindings) {
        const key =
            result.mode === 'runtime'
                ? `${finding.rule}:${finding.path ?? finding.id}`
                : finding.toolName ?? finding.id;
        const isSavingsOwner =
            savingsOwnerByGroup.get(key)?.id === finding.id;
        const tokensSaved = isSavingsOwner
            ? Math.max(0, finding.estimatedTokenImpact)
            : 0;
        const target = finding.path ?? finding.toolName ?? 'payload';
        actions.push({
            ...buildFixSpec({
                id: finding.id,
                title: finding.rule,
                rule: finding.rule,
                target,
                toolName: finding.toolName,
                message: finding.message,
                estimatedTokensSaved: tokensSaved,
                monthlySavingsUsd: estimateMonthlyCost(tokensSaved),
            }),
        });
    }

    actions.sort(
        (a, b) => b.estimatedTokensSaved - a.estimatedTokensSaved
    );
    const quantifiedActions = actions.filter(
        (action) => action.estimatedTokensSaved > 0
    );
    const advisoryActions = actions.filter(
        (action) => action.estimatedTokensSaved <= 0
    );
    const shouldFilterByEffort = actions.length >= 3 && effortFilter !== 'all';
    const visibleActions = shouldFilterByEffort
        ? quantifiedActions.filter((action) => action.effortTier === effortFilter)
        : quantifiedActions;
    const visibleAdvisoryActions = shouldFilterByEffort
        ? advisoryActions.filter((action) => action.effortTier === effortFilter)
        : advisoryActions;

    const defaultSelectedFixIds = new Set(
        quantifiedActions.map((action) => action.id)
    );
    const selectedFixIds =
        selectionState.result === result
            ? selectionState.ids
            : defaultSelectedFixIds;

    const isSelected = (item: ActionableFixSpec) =>
        selectedFixIds.has(item.id);
    const selectedFixes = actions.filter(isSelected);
    const selectedCount = selectedFixes.length;
    const selectedAdvisoryCount = selectedFixes.filter(
        (fix) => fix.estimatedTokensSaved <= 0
    ).length;
    const summedSelectedTokens = selectedFixes.reduce(
        (total, fix) => total + fix.estimatedTokensSaved,
        0
    );
    const selectedTokensSaved = Math.min(
        summedSelectedTokens,
        result.rawPayloadTokens
    );
    const hasOverlap = hasOverlappingTargets(selectedFixes);
    const modeledSavingsByCategory = selectedFixes.reduce(
        (totals, fix) => {
            const category =
                fix.id === 'whitespace-minify'
                    ? 'Whitespace'
                    : fix.title === 'schema.deep-nesting'
                      ? 'Nesting'
                      : fix.title.startsWith('runtime.')
                        ? 'Runtime'
                        : fix.title.startsWith('description.') ||
                            fix.title.startsWith('schema.duplicate-description')
                          ? 'Descriptions'
                          : 'Other';
            totals.set(
                category,
                (totals.get(category) ?? 0) + fix.monthlySavingsUsd
            );
            return totals;
        },
        new Map<string, number>()
    );
    const selectedMonthlySavingsUsd = Array.from(
        modeledSavingsByCategory.values()
    ).reduce((total, savings) => total + savings, 0);
    const modeledSavingsLineItems = Array.from(
        modeledSavingsByCategory.entries()
    ).filter(([, savings]) => savings > 0);
    const verifiedMonthlySavingsUsd = estimateMonthlyCost(verifiedTokenSavings);
    const cacheHitRatioFraction = Math.min(
        1,
        Math.max(0, cacheHitRatio / 100)
    );
    const cacheMissRatioPct = 100 - cacheHitRatioFraction * 100;
    const effectiveCachedPerMillion =
        cacheHitRatioFraction * preset.cacheReadPerMillion +
        (1 - cacheHitRatioFraction) * preset.cacheWritePerMillion;
    const effectiveCachedPct =
        preset.uncachedPerMillion > 0
            ? (effectiveCachedPerMillion / preset.uncachedPerMillion) * 100
            : 0;
    const cacheHitRatioPct = cacheHitRatioFraction * 100;

    const toggleFixSelection = (id: string) => {
        setSelectionState((current) => {
            const next = new Set(
                current.result === result
                    ? current.ids
                    : defaultSelectedFixIds
            );
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return { result, ids: next };
        });
    };

    const copySelectedPrompt = async () => {
        const prompt = buildOptimizationPrompt({
            mode: result.mode,
            selectedFixes,
            presetLabel: preset.label,
            cacheHitRatio,
            pricingModeLabel: useCachedPricing ? 'cached' : 'uncached',
        });

        try {
            await copyToClipboard(prompt);
            setCopyFeedback({ id: 'prompt', status: 'copied' });
        } catch {
            setCopyFeedback({ id: 'prompt', status: 'failed' });
        }

        if (copyFeedbackTimer.current !== null) {
            window.clearTimeout(copyFeedbackTimer.current);
        }
        copyFeedbackTimer.current = window.setTimeout(
            () => setCopyFeedback(null),
            1500
        );
    };

    const renderAction = (item: ActionableFixSpec) => (
        <FixActionCard
            key={item.id}
            item={item}
            selected={isSelected(item)}
            copyStatus={
                copyFeedback?.id === item.id ? copyFeedback.status : null
            }
            onToggleSelection={toggleFixSelection}
            onCopy={(fix) => void copySpec(fix)}
        />
    );

    return (
        <div className="space-y-4 rounded border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="text-xs uppercase tracking-wider text-slate-700">
                        {result.mode === 'runtime'
                            ? 'Runtime Response Cost & Action Plan'
                            : 'Estimated Standing Cost & Action Plan'}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600">
                        {preset.label} · {useCachedPricing ? 'cached' : 'uncached'} pricing · 22 workdays/mo · Not a billing invoice
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => void copySelectedPrompt()}
                    disabled={selectedCount === 0}
                    className="whitespace-nowrap rounded border border-sky-700 bg-sky-600 px-3 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-100 disabled:text-slate-500"
                >
                    {copyFeedback?.id === 'prompt'
                        ? copyFeedback.status === 'copied'
                            ? 'Copied'
                            : 'Copy failed'
                        : `Copy Selected as Prompt (${selectedCount})`}
                </button>
            </div>

            {/* Prioritized Action Plan */}
            <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs uppercase tracking-wider text-slate-700">
                        Prioritized Fixes ({quantifiedActions.length} actionable · {advisoryActions.length} advisory)
                    </div>
                    {actions.length >= 3 && (
                        <div
                            role="group"
                            aria-label="Filter fixes by effort"
                            className="flex flex-wrap gap-1"
                        >
                            {effortFilters.map((filter) => (
                                <button
                                    key={filter.value}
                                    type="button"
                                    aria-pressed={effortFilter === filter.value}
                                    onClick={() => setEffortFilter(filter.value)}
                                    className={`rounded border px-1.5 py-0.5 text-xs ${
                                        effortFilter === filter.value
                                            ? 'border-sky-600 bg-sky-50 text-sky-800'
                                            : 'border-slate-300 text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                                    }`}
                                >
                                    {filter.label}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                    <div className="flex flex-wrap items-center gap-x-2">
                        <span className="font-semibold">
                            {quantifiedActions.length} optimization{' '}
                            {quantifiedActions.length === 1
                                ? 'opportunity'
                                : 'opportunities'}
                        </span>
                        <span className="text-emerald-700">·</span>
                        <span>
                            Est. savings: up to ~{formatUsd(selectedMonthlySavingsUsd)}/mo
                        </span>
                    </div>
                    <div className="ml-auto flex flex-wrap items-center gap-x-2 text-xs text-emerald-800">
                        <span className="whitespace-nowrap">
                            {selectedCount} selected
                            {selectedAdvisoryCount > 0 &&
                                ` · ${selectedAdvisoryCount} advisory`}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">
                            ~{Math.round(selectedTokensSaved).toLocaleString()} tok/turn
                        </span>
                    </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <p className="whitespace-nowrap">
                        Modeled: {formatUsd(selectedMonthlySavingsUsd)}/mo
                        <span className="px-2 text-slate-500">·</span>
                        Verified: {formatUsd(verifiedMonthlySavingsUsd)}/mo (
                        {verifiedTokenSavings.toLocaleString()} tok)
                    </p>
                    <button
                        type="button"
                        aria-expanded={assumptionsOpen}
                        aria-controls={assumptionsId}
                        onClick={() => setAssumptionsOpen((open) => !open)}
                        className="whitespace-nowrap text-sky-700 hover:text-sky-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                    >
                        {assumptionsOpen
                            ? '▾ Details / Assumptions'
                            : '▸ Details / Assumptions'}
                    </button>
                </div>
                <div
                    id={assumptionsId}
                    hidden={!assumptionsOpen}
                    className="space-y-1 rounded border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600"
                >
                    <p>
                        Modeled line items:{' '}
                        {modeledSavingsLineItems.length > 0
                            ? modeledSavingsLineItems.map(([category, savings]) => (
                                  <span key={category}>
                                      {category} {formatUsd(savings)} ·{' '}
                                  </span>
                              ))
                            : 'No selected savings · '}
                        Total: {formatUsd(selectedMonthlySavingsUsd)}/mo.
                    </p>
                    <p>
                        {hasOverlap
                            ? 'Overlap caveat: estimates may share payload targets, so modeled savings can overlap.'
                            : 'No overlapping selected targets detected.'}
                    </p>
                    <p>
                        Outer whitespace: {result.encoding === 'byte_estimator'
                            ? 'estimated by byte estimator'
                            : 'measured by active tokenizer'}
                        {'; '}other fix deltas are structurally estimated or heuristic and unverified after edits.
                        Verified tokens only update after Apply to Editor and successful worker re-tokenization; dollar values remain modeled.
                    </p>
                    <p>
                        Cache multiplier: {cacheHitRatioPct.toFixed(1)}% × $
                        {preset.cacheReadPerMillion}/1M read +{' '}
                        {cacheMissRatioPct.toFixed(1)}% × $
                        {preset.cacheWritePerMillion}/1M write = $
                        {effectiveCachedPerMillion.toFixed(2)}/1M (
                        {effectiveCachedPct.toFixed(1)}% of $
                        {preset.uncachedPerMillion}/1M base).
                    </p>
                    <p>
                        Every cache miss is modeled at the write rate; TTL expiry
                        and repeated writes are excluded. Savings require provider
                        caching of the optimized portion, such as stable tool schemas.
                    </p>
                </div>

                {actions.length === 0 ? (
                    <p className="text-xs text-slate-700">
                        Clean payload—no immediate token-saving actions flagged.
                    </p>
                ) : (
                    <>
                        {quantifiedActions.length === 0 ? (
                            <p className="text-xs text-slate-700">
                                No quantified token-saving fixes found.
                            </p>
                        ) : visibleActions.length === 0 ? (
                            <p className="text-xs text-slate-600">
                                No fixes match this effort tier.
                            </p>
                        ) : (
                            <ul className="space-y-2 text-sm">
                                {visibleActions.map((item) => renderAction(item))}
                            </ul>
                        )}

                        {visibleAdvisoryActions.length > 0 && (
                            <div className="space-y-2 border-t border-slate-200 pt-3">
                                <h3 className="text-xs uppercase tracking-wider text-slate-600">
                                    Advisory (unquantified)
                                </h3>
                                <ul className="space-y-2 text-sm">
                                    {visibleAdvisoryActions.map((item) =>
                                        renderAction(item)
                                    )}
                                </ul>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}

import type { CategoryBreakdown, TokenCategory } from '../types/payload';

const CATEGORY_COLORS: Record<TokenCategory, string> = {
  tool_descriptions: 'bg-sky-400',
  param_descriptions: 'bg-indigo-400',
  enums: 'bg-amber-400',
  names_and_keys: 'bg-emerald-400',
  structure_overhead: 'bg-slate-500',
};

interface CategoryAttributionBarProps {
  breakdown?: CategoryBreakdown[];
  totalTokens: number;
}

export function CategoryAttributionBar({
  breakdown,
  totalTokens,
}: CategoryAttributionBarProps) {
  if (!Array.isArray(breakdown) || breakdown.length === 0) return null;

  const total = breakdown.reduce((sum, item) => sum + (item.tokens ?? 0), 0);
  if (total === 0) return null;

  return (
    <div className="space-y-3 rounded border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between">
        <h2 className="text-xs uppercase tracking-wider text-slate-700">
          Category Token Attribution
        </h2>
        <span className="text-xs text-slate-700">
          {total.toLocaleString()} / {totalTokens.toLocaleString()} leaf-attributed tok
        </span>
      </div>
      <p className="text-xs text-slate-600">
        Category shares cover attributed leaf values only
        {total < totalTokens
          ? `; the remaining ${(totalTokens - total).toLocaleString()} tok are container/unescaped text tokens.`
          : '.'}
      </p>

      {/* Stacked bar */}
      <div className="flex h-3 w-full overflow-hidden rounded bg-slate-100">
        {breakdown.map((item) =>
          item.sharePct > 0 ? (
            <div
              key={item.category}
              title={`${item.label}: ${item.tokens} tok (${item.sharePct}%)`}
              className={CATEGORY_COLORS[item.category]}
              style={{ width: `${Math.min(100, item.sharePct)}%` }}
            />
          ) : null
        )}
      </div>

      {/* Legend */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        {breakdown.map((item) => (
          <div
            key={item.category}
            className="flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2 truncate text-slate-800">
              <span
                className={`h-2.5 w-2.5 rounded-sm shrink-0 ${
                  CATEGORY_COLORS[item.category]
                }`}
              />
              <span className="truncate">{item.label}</span>
            </span>
            <span className="shrink-0 text-slate-700">
              {item.tokens} ({item.sharePct}%)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

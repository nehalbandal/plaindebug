import {
  calculateBudget,
  type BucketCost,
  type EstimatorMode,
  type TrimSuggestion,
} from './budget.ts';

type Contributor = {
  label: string;
  tokens: number;
  percent: number;
};

export function buildMarkdownReport({
  windowLabel,
  windowSize,
  outputReserve,
  costs,
  summary,
  contributors,
  suggestions,
  mode,
}: {
  windowLabel: string;
  windowSize: number;
  outputReserve: number;
  costs: BucketCost[];
  summary: ReturnType<typeof calculateBudget>;
  contributors: Contributor[];
  suggestions: TrimSuggestion[];
  mode: EstimatorMode;
}) {
  const remainingLabel = summary.overflow > 0
    ? `${formatNumber(summary.overflow)} tokens over budget`
    : `${formatNumber(summary.remaining)} tokens remaining`;

  return [
    '# Context Budget Report',
    '',
    '| Budget item | Tokens |',
    '| --- | ---: |',
    `| Model window (${windowLabel}) | ${formatNumber(windowSize)} |`,
    `| Output reserve | ${formatNumber(Math.max(0, outputReserve))} |`,
    `| Available input | ${formatNumber(summary.inputBudget)} |`,
    `| Total used | ${formatNumber(summary.used)} |`,
    `| Remaining / over budget | ${remainingLabel} |`,
    `| Budget used | ${summary.percent}% |`,
    '',
    `**Estimator:** ${mode === 'balanced' ? 'Balanced' : 'Conservative (+15%)'}, approximate and deterministic.`,
    '',
    '## Bucket breakdown',
    '',
    '| Context bucket | Tokens | Share of input |',
    '| --- | ---: | ---: |',
    ...costs.map((cost) => `| ${cost.bucket.name} | ${formatNumber(cost.tokens)} | ${cost.share}% |`),
    '',
    '## Top 5 contributors',
    '',
    '| Contributor | Tokens | Share of used input |',
    '| --- | ---: | ---: |',
    ...(contributors.length
      ? contributors.map((item) => `| ${item.label} | ${formatNumber(item.tokens)} | ${item.percent}% |`)
      : ['| — | 0 | 0% |']),
    '',
    '## Active trim suggestions',
    '',
    ...(suggestions.length
      ? suggestions.map((item) => `- **${item.title}.** ${item.detail}${item.savings ? ` (about ${formatNumber(item.savings)} tokens saved).` : ''}`)
      : ['- No rule-based trim suggestions triggered.']),
  ].join('\n');
}

function formatNumber(value: number) {
  return new Intl.NumberFormat('en-US').format(value);
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateBudget } from '../src/budget.ts';
import { buildMarkdownReport } from '../src/report.ts';

test('Markdown report includes full budget, bucket table, contributors and active suggestions', () => {
  const report = buildMarkdownReport({
    windowLabel: '128K',
    windowSize: 128_000,
    outputReserve: 4_096,
    costs: [{
      bucket: {
        id: 'system',
        name: 'System Prompt',
        kind: 'prose',
        color: 'system',
        content: 'prompt',
        enabled: true,
      },
      tokens: 100,
      share: 100,
    }],
    summary: calculateBudget(128_000, 4_096, 100),
    contributors: [{ label: 'System Prompt', tokens: 100, percent: 100 }],
    suggestions: [{
      id: 'system-share',
      title: 'System Prompt is 100% of input',
      detail: 'Summarize this section.',
    }],
    mode: 'balanced',
  });

  assert.match(report, /\| Model window \(128K\) \| 128,000 \|/);
  assert.match(report, /\| Output reserve \| 4,096 \|/);
  assert.match(report, /\| Available input \| 123,904 \|/);
  assert.match(report, /\| Total used \| 100 \|/);
  assert.match(report, /\| Remaining \/ over budget \| 123,804 tokens remaining \|/);
  assert.match(report, /\| System Prompt \| 100 \| 100% \|/);
  assert.match(report, /\| Contributor \| Tokens \| Share of used input \|/);
  assert.match(report, /System Prompt is 100% of input/);
});

test('Markdown report explicitly shows overflow when the input budget is exceeded', () => {
  const report = buildMarkdownReport({
    windowLabel: 'Custom (100)',
    windowSize: 100,
    outputReserve: 25,
    costs: [],
    summary: calculateBudget(100, 25, 90),
    contributors: [],
    suggestions: [],
    mode: 'conservative',
  });

  assert.match(report, /\| Remaining \/ over budget \| 15 tokens over budget \|/);
  assert.match(report, /\| Budget used \| 120% \|/);
});

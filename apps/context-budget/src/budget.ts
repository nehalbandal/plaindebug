export type EstimatorMode = 'balanced' | 'conservative';
export type BucketKind = 'prose' | 'json' | 'auto';
export type BucketColor = 'system' | 'tools' | 'memory' | 'rag' | 'history' | 'custom';

export type ContextBucket = {
  id: string;
  name: string;
  kind: BucketKind;
  color: BucketColor;
  content: string;
  enabled: boolean;
  removable?: boolean;
};

export type ToolCost = {
  name: string;
  tokens: number;
  descriptionTokens: number;
};

export type BucketCost = {
  bucket: ContextBucket;
  tokens: number;
  share: number;
};

export type BudgetSummary = {
  inputBudget: number;
  used: number;
  remaining: number;
  overflow: number;
  percent: number;
};

export type TrimSuggestion = {
  id: string;
  title: string;
  detail: string;
  bucketId?: string;
  savings?: number;
};

export const DEFAULT_BUCKETS: ContextBucket[] = [
  { id: 'system', name: 'System Prompt', kind: 'prose', color: 'system', content: '', enabled: true },
  { id: 'tools', name: 'Tool Declarations / MCP Schemas', kind: 'json', color: 'tools', content: '', enabled: true },
  { id: 'memory', name: 'Memory / User Instructions', kind: 'prose', color: 'memory', content: '', enabled: true },
  { id: 'rag', name: 'RAG / Retrieved Chunks', kind: 'auto', color: 'rag', content: '', enabled: true },
  { id: 'history', name: 'Conversation History', kind: 'auto', color: 'history', content: '', enabled: true },
];

export function detectKind(text: string, preferred: BucketKind = 'auto'): 'prose' | 'json' {
  if (preferred !== 'auto') return preferred;
  const trimmed = text.trim();
  if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && isJson(trimmed)) return 'json';
  return 'prose';
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export function estimateTokens(
  text: string,
  mode: EstimatorMode = 'balanced',
  preferredKind: BucketKind = 'auto',
): number {
  if (!text.trim()) return 0;
  const kind = detectKind(text, preferredKind);
  const base = kind === 'json' ? estimateJsonUnits(text) : estimateProseUnits(text);
  return mode === 'conservative' ? Math.ceil(base * 1.15) : base;
}

function estimateProseUnits(text: string): number {
  const words = text.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];
  const wordUnits = words.reduce((total, item) => {
    if (/^[\p{L}\p{N}_]+$/u.test(item)) return total + Math.max(1, Math.ceil(item.length / 4));
    return total + 1;
  }, 0);
  return Math.ceil(wordUnits * 0.88);
}

function estimateJsonUnits(text: string): number {
  const units = text.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];
  const weighted = units.reduce((total, item) => {
    if (/^[\p{L}\p{N}_]+$/u.test(item)) return total + Math.max(1, Math.ceil(item.length / 4));
    return total + 1;
  }, 0);
  const whitespaceRuns = text.match(/[ \t\r\n]+/g) ?? [];
  const whitespaceUnits = whitespaceRuns.reduce((total, run) => total + Math.ceil(run.length / 4), 0);
  return Math.ceil(weighted * 1.08) + whitespaceUnits;
}

export function parseToolBreakdown(
  text: string,
  mode: EstimatorMode = 'balanced',
): ToolCost[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const tools = findTools(parsed);
  return tools.map((tool, index) => {
    const name = typeof tool.name === 'string' && tool.name
      ? tool.name
      : `Tool ${index + 1}`;
    const description = typeof tool.description === 'string' ? tool.description : '';
    return {
      name,
      tokens: estimateTokens(JSON.stringify(tool), mode, 'json'),
      descriptionTokens: estimateTokens(description, mode, 'prose'),
    };
  });
}

function findTools(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value) && value.every(isTool)) return value;
  if (!isRecord(value)) return [];
  if (Array.isArray(value.tools) && value.tools.every(isTool)) return value.tools;
  if (isRecord(value.result) && Array.isArray(value.result.tools) && value.result.tools.every(isTool)) {
    return value.result.tools;
  }
  return [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTool(value: unknown): value is Record<string, unknown> {
  return isRecord(value);
}

export function calculateBudget(
  windowSize: number,
  outputReserve: number,
  used: number,
): BudgetSummary {
  const inputBudget = Math.max(0, Math.floor(windowSize) - Math.max(0, Math.floor(outputReserve)));
  const safeUsed = Math.max(0, Math.floor(used));
  const remaining = inputBudget - safeUsed;
  return {
    inputBudget,
    used: safeUsed,
    remaining: Math.max(0, remaining),
    overflow: Math.max(0, -remaining),
    percent: inputBudget > 0 ? Math.round((safeUsed / inputBudget) * 100) : safeUsed > 0 ? 100 : 0,
  };
}

export function minifyJsonSavings(
  text: string,
  mode: EstimatorMode = 'balanced',
): { minified?: string; savings: number } {
  try {
    const parsed: unknown = JSON.parse(text);
    const minified = JSON.stringify(parsed);
    return {
      minified,
      savings: Math.max(
        0,
        estimateTokens(text, mode, 'json') - estimateTokens(minified, mode, 'json'),
      ),
    };
  } catch {
    return { savings: 0 };
  }
}

export function getTrimSuggestions(
  costs: BucketCost[],
  toolsByBucket: Map<string, ToolCost[]>,
  mode: EstimatorMode,
): TrimSuggestion[] {
  const suggestions: TrimSuggestion[] = [];
  const total = costs.reduce((sum, item) => sum + item.tokens, 0);

  for (const cost of costs) {
    if (total > 0 && cost.tokens / total > 0.4) {
      suggestions.push({
        id: `${cost.bucket.id}-share`,
        bucketId: cost.bucket.id,
        title: `${cost.bucket.name} is ${Math.round((cost.tokens / total) * 100)}% of input`,
        detail: 'Summarize this section or retrieve only the relevant parts dynamically.',
      });
    }

    if (cost.bucket.id === 'history' && total > 0 && cost.tokens / total > 0.3) {
      suggestions.push({
        id: 'history-window',
        bucketId: 'history',
        title: 'Conversation history exceeds 30% of input',
        detail: 'Use a sliding window or rolling summary to retain recent context with fewer tokens.',
      });
    }

    if (cost.bucket.id === 'tools') {
      for (const tool of toolsByBucket.get(cost.bucket.id) ?? []) {
        if (tool.descriptionTokens > 120) {
          suggestions.push({
            id: `tool-description-${tool.name}`,
            bucketId: cost.bucket.id,
            title: `${tool.name} description is ${tool.descriptionTokens} tokens`,
            detail: 'Tighten the description and move examples or extended guidance into tool documentation.',
          });
        }
      }

      const minified = minifyJsonSavings(cost.bucket.content, mode);
      if (minified.savings > 0) {
        suggestions.push({
          id: 'minify-tools',
          bucketId: cost.bucket.id,
          title: `Pretty-printed tool JSON adds about ${minified.savings} tokens`,
          detail: 'Minify the declarations to remove whitespace and indentation without changing their meaning.',
          savings: minified.savings,
        });
      }
    }
  }
  return suggestions;
}

export function topContributors(
  buckets: BucketCost[],
  toolsByBucket: Map<string, ToolCost[]>,
  totalInput: number,
): Array<{ id: string; label: string; tokens: number; percent: number }> {
  const contributors = buckets.flatMap(({ bucket, tokens }) => {
    const tools = bucket.id === 'tools' ? toolsByBucket.get(bucket.id) ?? [] : [];
    if (!tools.length) {
      return tokens > 0
        ? [{ id: bucket.id, label: bucket.name, tokens }]
        : [];
    }
    return tools.map((tool) => ({
      id: `${bucket.id}-${tool.name}`,
      label: `Tool: ${tool.name}`,
      tokens: tool.tokens,
    }));
  });
  return contributors
    .map((item) => ({
      ...item,
      percent: totalInput > 0 ? Math.round((item.tokens / totalInput) * 100) : 0,
    }))
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 5);
}

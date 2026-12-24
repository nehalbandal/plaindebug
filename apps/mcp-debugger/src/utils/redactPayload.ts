export type RedactionCategory =
  | 'Sensitive field'
  | 'Bearer token'
  | 'API key'
  | 'Email'
  | 'IPv4 address'
  | 'UUID';

export interface RedactionScan {
  value: unknown;
  counts: Partial<Record<RedactionCategory, number>>;
}

const sensitiveKeyPattern = /password|passwd|secret|token|authorization|apikey/;
const patterns: { category: RedactionCategory; pattern: RegExp }[] = [
  { category: 'Bearer token', pattern: /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi },
  { category: 'API key', pattern: /\bsk-[A-Za-z0-9_-]{8,}\b/g },
  { category: 'API key', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { category: 'API key', pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  { category: 'Email', pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { category: 'IPv4 address', pattern: /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g },
  { category: 'UUID', pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi },
];

function increment(counts: RedactionScan['counts'], category: RedactionCategory) {
  counts[category] = (counts[category] ?? 0) + 1;
}

function countPatternMatches(value: unknown, counts: RedactionScan['counts']) {
  if (typeof value === 'string') {
    for (const { category, pattern } of patterns) {
      pattern.lastIndex = 0;
      const matches = value.match(pattern);
      if (matches) {
        counts[category] = (counts[category] ?? 0) + matches.length;
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item) => countPatternMatches(item, counts));
    return;
  }

  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach((child) => countPatternMatches(child, counts));
  }
}

function redactValue(value: unknown, counts: RedactionScan['counts']): unknown {
  if (typeof value === 'string') {
    let redacted = value;
    for (const { category, pattern } of patterns) {
      redacted = redacted.replace(pattern, () => {
        increment(counts, category);
        return '[REDACTED]';
      });
    }
    return redacted;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, counts));
  }

  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        if (sensitiveKeyPattern.test(key.replace(/[^a-z]/gi, '').toLowerCase())) {
          const previousCount = Object.values(counts).reduce(
            (total, count = 0) => total + count,
            0,
          );
          countPatternMatches(child, counts);
          const currentCount = Object.values(counts).reduce(
            (total, count = 0) => total + count,
            0,
          );
          if (currentCount === previousCount) increment(counts, 'Sensitive field');
          return [key, '[REDACTED]'];
        }
        return [key, redactValue(child, counts)];
      }),
    );
  }

  return value;
}

export function redactPayload(value: unknown): RedactionScan {
  const counts: RedactionScan['counts'] = {};
  return { value: redactValue(value, counts), counts };
}

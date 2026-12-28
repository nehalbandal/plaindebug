import type {
  JsonValue,
  RedactionCategory,
  RedactionHit,
  RedactionOptions,
  RedactionResult,
} from './types.ts';

const sensitiveKeyPattern = /password|passwd|secret|token|authorization|apikey/;
// "max_tokens" and "tokenCount" measure usage. A singular "token" or "access_token" does not.
const tokenCountKeyPattern = /tokens|token(count|limit|budget)/;
const credentialPatterns: { category: RedactionCategory; pattern: RegExp }[] = [
  { category: 'Bearer token', pattern: /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi },
  { category: 'API key', pattern: /\bsk-[A-Za-z0-9_-]{8,}\b/g },
  { category: 'API key', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { category: 'API key', pattern: /\bAKIA[0-9A-Z]{16}\b/g },
];
const piiPatterns: { category: RedactionCategory; pattern: RegExp }[] = [
  { category: 'Email', pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { category: 'UUID', pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi },
  { category: 'IPv4 address', pattern: /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g },
  { category: 'US SSN', pattern: /(?<![\w-])(?!000|666|9)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\w-])/g },
  // Phone numbers need a "+" country code or North American separators, so that
  // timestamps and numeric IDs are left alone.
  { category: 'Phone number', pattern: /(?<![\w+])\+[1-9](?:[ .()-]{0,2}\d){7,14}(?![ .()-]{0,2}\d|\w)/g },
  { category: 'Phone number', pattern: /(?<![\w+.-])(?:1[ .-])?(?:\([2-9]\d{2}\) ?\d{3}[ .-]|[2-9]\d{2}([ .-])\d{3}(?:\1|-))\d{4}(?![\w-]|\.\d)/g },
];
const categories: RedactionCategory[] = [
  'Sensitive field',
  'Bearer token',
  'API key',
  'Email',
  'IPv4 address',
  'UUID',
  'US SSN',
  'Phone number',
];

type Counts = Partial<Record<RedactionCategory, number>>;

function patternsFor(options: RedactionOptions) {
  return options.includePii
    ? [...credentialPatterns, ...piiPatterns]
    : credentialPatterns;
}

function increment(counts: Counts, category: RedactionCategory) {
  counts[category] = (counts[category] ?? 0) + 1;
}

function countPatternMatches(value: JsonValue, patterns: typeof credentialPatterns, counts: Counts) {
  if (typeof value === 'string') {
    for (const { category, pattern } of patterns) {
      pattern.lastIndex = 0;
      const matches = value.match(pattern);
      if (matches) counts[category] = (counts[category] ?? 0) + matches.length;
    }
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item) => countPatternMatches(item, patterns, counts));
    return;
  }

  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach((child) => countPatternMatches(child, patterns, counts));
  }
}

function redactString(value: string, patterns: typeof credentialPatterns, counts: Counts) {
  let output = value;
  for (const { category, pattern } of patterns) {
    output = output.replace(pattern, () => {
      increment(counts, category);
      return '[REDACTED]';
    });
  }
  return output;
}

function isSensitiveField(key: string, value: JsonValue) {
  // A tokenizer is a model setting, not a credential.
  const name = key.replace(/[^a-z]/gi, '').toLowerCase().replace(/tokenizer/g, '');
  if (!sensitiveKeyPattern.test(name)) return false;
  if (!tokenCountKeyPattern.test(name) || /password|passwd|secret|authorization|apikey/.test(name)) return true;

  // Counts are numbers. Keep their breakdowns and schema definitions readable too.
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return false;
  if (typeof value !== 'object' || Array.isArray(value)) return true;
  const isNumericSchema = typeof value.type === 'string' && /^(integer|number)$/.test(value.type);
  return !(isNumericSchema || name.endsWith('details'));
}

function redactValue(value: JsonValue, patterns: typeof credentialPatterns, counts: Counts): JsonValue {
  if (typeof value === 'string') return redactString(value, patterns, counts);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, patterns, counts));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        if (isSensitiveField(key, child)) {
          const previousCount = countTotal(counts);
          countPatternMatches(child, patterns, counts);
          if (countTotal(counts) === previousCount) increment(counts, 'Sensitive field');
          return [key, '[REDACTED]'];
        }
        return [key, redactValue(child, patterns, counts)];
      }),
    );
  }
  return value;
}

function countTotal(counts: Counts) {
  return Object.values(counts).reduce((total, count = 0) => total + count, 0);
}

function toHits(counts: Counts): RedactionHit[] {
  return categories.flatMap((category) => {
    const count = counts[category];
    return count ? [{ category, count }] : [];
  });
}

function result<T>(value: T, counts: Counts): RedactionResult<T> {
  const hits = toHits(counts);
  return { value, count: countTotal(counts), hits };
}

export function redactJson(
  value: JsonValue,
  options: RedactionOptions = { includePii: true },
): RedactionResult<JsonValue> {
  const counts: Counts = {};
  return result(redactValue(value, patternsFor(options), counts), counts);
}

export function redactText(
  value: string,
  options: RedactionOptions = { includePii: true },
): RedactionResult<string> {
  const counts: Counts = {};
  return result(redactString(value, patternsFor(options), counts), counts);
}

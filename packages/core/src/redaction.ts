import type {
  DiffChange,
  JsonValue,
  RedactionCategory,
  RedactionHit,
  RedactionOptions,
  RedactionResult,
} from './types.ts';

const sensitiveKeyPattern = /password|passwd|secret|token|authorization|apikey/;
// "max_tokens" and "tokenCount" measure usage. A singular "token" or "access_token" does not.
const tokenCountKeyPattern = /tokens|token(count|limit|budget)/;
// Names that are also common in schemas, so a schema under one of them stays readable.
const credentialKeyPattern = /passphrase|privatekey|accesskey|signingkey|encryptionkey/;
const jsonSchemaTypePattern = /^(string|number|integer|boolean|object|array|null)$/;
// Encrypted reasoning is long base64. A function signature is not.
const encodedBlobPattern = /^[A-Za-z0-9+/_=-]{40,}$/;
const REDACTED = '[REDACTED]';

// Quotes may be escaped, because logs often hold JSON inside a JSON string.
// Repeats are capped so that long runs of backslashes stay fast.
const quotedPattern = /^(\\{0,7}["'])((?:(?!\1)(?:\\.|[^\\\r\n]))*)\1/;
const quotedOrRestOfLine = String.raw`(?:(\\{0,7}["'])(?:(?!\4)(?:\\.|[^\\\r\n]))*\4|\\{0,7}["'][^\r\n]*)`;
const unquoted = String.raw`(?:(?!\\{1,7}[nrt"'])[^\s"'<>])+`;
const privateKeyPattern = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const cookieHeaderPattern = /(?:(?<![\w-])|(?<=\\[nrt]))((?:set-)?cookie(?:\\{0,7}["'])?\s*:\s*(?:\\{0,7}["'])?)[^\s=;"'\\]+=(?:"[^"\r\n]*"|[^\s;"'\\]*)(?:;[ \t]*[^\s=;"'\\]+(?:=(?:"[^"\r\n]*"|[^;"'\\\r\n]*))?)*/gi;
const urlPasswordPattern = /\b([a-z][a-z0-9+.-]{0,20}:\/\/[^\s:/@"'<>]*:)([^\s/"'<>]+)@/gi;
const urlQueryPattern = /([?&])([\w.%-]+)=((?:(?!\\{1,7}[nrt"'])[^\s&#"'<>])+)/g;
// A line such as DB_PASS=two words, as printed by "env". The value can contain spaces.
const envLinePattern = /^([ \t]*(?:export[ \t]+)?)([A-Z][A-Z0-9_]*)(=|:[ \t]+)([^\r\n]+)/gm;
const assignmentPattern = new RegExp(String.raw`(?<![\w.-])()([\w.-]+)(=)(?!=)(?:${quotedOrRestOfLine}|${unquoted})`, 'g');
const quotedKeyPattern = new RegExp(String.raw`(\\{0,7}["'])([\w.-]+)(\1\s*:\s*)(?:${quotedOrRestOfLine}|-?\d[\d.]*)`, 'g');

// Keys that vendors mark with a fixed prefix. Each needs a long random part after the prefix,
// so names such as "npm_config_registry" stay readable. Prefixes are case-sensitive.
const vendorKeyFormats = [
  String.raw`gh[pousr]_[\w-]{20,}(?:\.[\w-]{10,}){0,2}`, // GitHub; app tokens hold a JWT, with dots
  String.raw`github_pat_\w{20,}`,
  String.raw`xox[a-z]-[\w-]{10,}`, // Slack
  String.raw`xapp-\d-[\w-]{10,}`,
  String.raw`(?<=hooks\.slack\.com/(?:services|workflows|triggers)/)[\w+/-]{20,}`,
  String.raw`AIza[\w-]{35}`, // Google
  String.raw`[sr]k_(?:live|test|prod)_[A-Za-z0-9]{10,}`, // Stripe
  String.raw`npm_[A-Za-z0-9]{36,}`,
  String.raw`hf_[A-Za-z0-9]{30,}`, // Hugging Face
  String.raw`gl(?:pat|dt|rt|ptt|cbt)-[\w-]{20,}(?:\.[0-9a-z]{2,10}){0,2}`, // GitLab
  String.raw`gsk_[A-Za-z0-9]{40,}`, // Groq
  String.raw`pcsk_\w{40,}`, // Pinecone
  String.raw`pplx-[A-Za-z0-9]{40,}`, // Perplexity
  String.raw`cf(?:k|ut|at|ast)_[A-Za-z0-9]{40,}`, // Cloudflare
  String.raw`A[KS]IA[0-9A-Z]{16}\b`, // AWS
];
// A Telegram bot token has no prefix, but in a web address it follows the word "bot".
const telegramTokenPattern = /(?:\b|(?<=\\[nrt])|(?<=\/bot))\d{5,16}:A[\w-]{34}(?![\w-])/g;

// In JSON text a line break is the two characters "\n", so a value can follow the letter "n".
// (?<=\\[nrt]) lets a pattern start there. An email must also not swallow that letter.
const credentialPatterns: { category: RedactionCategory; pattern: RegExp }[] = [
  // A bare JWT is matched here too, so that "Bearer <JWT>" counts once.
  { category: 'Bearer token', pattern: /(?:\b|(?<=\\[nrt]))Bearer\s+[A-Za-z0-9._~+/-]+=*|(?:(?<![\w-])|(?<=\\[nrt]))eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/gi },
  { category: 'API key', pattern: /(?:\b|(?<=\\[nrt]))sk-[A-Za-z0-9_-]{8,}\b/g },
  { category: 'API key', pattern: new RegExp(String.raw`(?:\b|(?<=\\[nrt]))(?:${vendorKeyFormats.join('|')})`, 'g') },
  { category: 'API key', pattern: telegramTokenPattern },
];
// "version 1.2.3.4" and "Chrome/120.0.0.0" have the shape of an IP address. Only these clear
// cases are kept: "host/10.0.0.1" and "user@10.0.0.1" are real addresses.
const versionBefore = String.raw`(?<!version(?:\\{0,7}["'])?\s{0,3}[:=]?\s{0,3}(?:\\{0,7}["'])?|(?:Chrome|Chromium|Edg|OPR)/)`;
const dottedVersionPattern = /^\d+(?:\.\d+){3}$/;
const ipv4 = String.raw`(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b`;

const piiPatterns: { category: RedactionCategory; pattern: RegExp }[] = [
  // "git@github.com" is the login every Git server uses, not a person.
  { category: 'Email', pattern: /(?:(?<!\\(?=[nrt]))\b|(?<=\\[nrt]))(?!git@)[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { category: 'UUID', pattern: /(?:\b|(?<=\\[nrt]))[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi },
  { category: 'IPv4 address', pattern: new RegExp(String.raw`(?:\b|(?<=\\[nrt]))${versionBefore}${ipv4}`, 'gi') },
  { category: 'US SSN', pattern: /(?:(?<![\w-])|(?<=\\[nrt]))(?!000|666|9)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\w-])/g },
  // Phone numbers need a "+" country code or North American separators, so that
  // timestamps and numeric IDs are left alone.
  { category: 'Phone number', pattern: /(?:(?<![\w+])|(?<=\\[nrt]))\+[1-9](?:[ .()-]{0,2}\d){7,14}(?![ .()-]{0,2}\d|\w)/g },
  { category: 'Phone number', pattern: /(?:(?<![\w+.-])|(?<=\\[nrt]))(?:1[ .-])?(?:\([2-9]\d{2}\) ?\d{3}[ .-]|[2-9]\d{2}([ .-])\d{3}(?:\1|-))\d{4}(?![\w-]|\.\d)/g },
];
const categories: RedactionCategory[] = [
  'Sensitive field',
  'Bearer token',
  'API key',
  'Private key',
  'Cookie',
  'URL credential',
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

function mask(counts: Counts, category: RedactionCategory) {
  increment(counts, category);
  return REDACTED;
}

function isSensitiveText(key: string, value: string) {
  // Text has no types, so read "max_tokens=100" as the number it is.
  const isCount = /^\d[\d.,]*$/.test(value) && tokenCountKeyPattern.test(normalizeKey(key));
  return isSensitiveField(key, isCount ? Number.parseFloat(value) : value);
}

function maskAssignedValue(key: string, raw: string, counts: Counts) {
  const quoted = quotedPattern.exec(raw);
  const value = quoted ? quoted[2] : raw;
  if (!value || value.startsWith(REDACTED) || !isSensitiveText(key, value)) return raw;
  const masked = mask(counts, 'Sensitive field');
  return quoted ? quoted[1] + masked + raw.slice(quoted[1].length + value.length) : masked;
}

// Finds secrets by the name next to them: headers, URLs, KEY=value and embedded JSON.
function redactNamedSecrets(text: string, counts: Counts) {
  const maskAssignment = (match: string, before: string, key: string, separator: string) => {
    const prefix = before + key + separator;
    return prefix + maskAssignedValue(key, match.slice(prefix.length), counts);
  };

  return text
    .replace(privateKeyPattern, () => mask(counts, 'Private key'))
    .replace(cookieHeaderPattern, (_match, header: string) => header + mask(counts, 'Cookie'))
    .replace(urlPasswordPattern, (match, before: string, password: string) =>
      password === REDACTED ? match : `${before}${mask(counts, 'URL credential')}@`)
    .replace(urlQueryPattern, (match, before: string, key: string, value: string) => {
      const isSigned = /^(key|sig)$|signature$/i.test(key) && value.length >= 16;
      if (value.startsWith(REDACTED) || !(isSigned || isSensitiveText(key, value))) return match;
      return `${before}${key}=${mask(counts, 'URL credential')}`;
    })
    .replace(envLinePattern, maskAssignment)
    .replace(assignmentPattern, maskAssignment)
    .replace(quotedKeyPattern, maskAssignment);
}

function redactString(value: string, patterns: typeof credentialPatterns, counts: Counts) {
  let output = redactNamedSecrets(value, counts);
  for (const { category, pattern } of patterns) {
    output = output.replace(pattern, () => {
      increment(counts, category);
      return REDACTED;
    });
  }
  return output;
}

function normalizeKey(key: string) {
  // A tokenizer is a model setting, not a credential.
  return key.replace(/[^a-z]/gi, '').toLowerCase().replace(/tokenizer/g, '');
}

function isJsonSchema(value: JsonValue) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && typeof value.type === 'string' && jsonSchemaTypePattern.test(value.type);
}

// "DB_PASS" and "dbPass" are passwords. "bypass", "PWD" and a pass/fail "pass" are not.
function endsInPass(key: string) {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').split(/[^A-Za-z0-9]+/).filter(Boolean);
  return words.length > 1 && /^(pass|pwd)$/i.test(words[words.length - 1]);
}

function isCookieKey(key: string) {
  return /cookies?$/.test(normalizeKey(key));
}

function isEncryptedReasoning(key: string, value: JsonValue, parentType: JsonValue | undefined) {
  if (typeof value !== 'string' || !value) return false;
  const name = normalizeKey(key);
  return name === 'encryptedcontent'
    || (name === 'data' && parentType === 'redacted_thinking')
    || (/^(thought)?signature$/.test(name) && encodedBlobPattern.test(value));
}

function isSensitiveField(key: string, value: JsonValue) {
  const name = normalizeKey(key);
  if (!sensitiveKeyPattern.test(name)) {
    if (credentialKeyPattern.test(name)) return typeof value !== 'boolean' && !isJsonSchema(value);
    return endsInPass(key) && typeof value === 'string';
  }
  if (!tokenCountKeyPattern.test(name) || /password|passwd|secret|authorization|apikey/.test(name)) return true;

  // Counts are numbers. Keep their breakdowns and schema definitions readable too.
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return false;
  if (typeof value !== 'object' || Array.isArray(value)) return true;
  const isNumericSchema = typeof value.type === 'string' && /^(integer|number)$/.test(value.type);
  return !(isNumericSchema || name.endsWith('details'));
}

// Environment variables and headers are often listed as { name, value } or { key, value }.
function nameOfValue(record: { [key: string]: JsonValue }, key: string) {
  const pairName = [record.name, record.key].find((name) => typeof name === 'string');
  return key === 'value' && typeof pairName === 'string' ? pairName : key;
}

/** Whether the key, rather than the value, shows that `record[key]` is secret. */
export function hasSensitiveKey(record: { [key: string]: JsonValue }, key: string): boolean {
  if (!Object.hasOwn(record, key)) return false;
  const name = nameOfValue(record, key);
  const value = record[key];
  return (isCookieKey(name) && !isJsonSchema(value))
    || isSensitiveField(name, value) || isEncryptedReasoning(key, value, record.type);
}

// Keeps cookie names and settings such as "domain", and masks the values.
function redactCookies(value: JsonValue, patterns: typeof credentialPatterns, counts: Counts): JsonValue {
  if (value === null || value === '' || typeof value === 'boolean') return value;
  if (typeof value !== 'object') return mask(counts, 'Cookie');
  if (Array.isArray(value)) return value.map((item) => redactCookies(item, patterns, counts));
  const isCookieRecord = 'name' in value && 'value' in value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      isCookieRecord && key !== 'value'
        ? redactValue(child, patterns, counts)
        : redactCookies(child, patterns, counts),
    ]),
  );
}

function redactValue(value: JsonValue, patterns: typeof credentialPatterns, counts: Counts): JsonValue {
  if (typeof value === 'string') return redactString(value, patterns, counts);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, patterns, counts));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        const name = nameOfValue(value, key);
        if (isCookieKey(name) && !isJsonSchema(child)) return [key, redactCookies(child, patterns, counts)];
        if (isSensitiveField(name, child) || isEncryptedReasoning(key, child, value.type)) {
          const previousCount = countTotal(counts);
          countPatternMatches(child, patterns, counts);
          if (countTotal(counts) === previousCount) increment(counts, 'Sensitive field');
          return [key, REDACTED];
        }
        // The name says that a value such as "1.2.3.4" is not an IP address.
        if (/version$/i.test(name) && typeof child === 'string' && dottedVersionPattern.test(child)) return [key, child];
        return [key, redactValue(child, patterns, counts)];
      }),
    );
  }
  return value;
}

/** Hides the values of a change when its key says they are secret. Use before sharing a change. */
export function redactChange(change: DiffChange): DiffChange {
  if (!change.sensitive) return change;
  // The title and id of an enum change hold the value too.
  const enumTitle = /^Enum value (?:added|removed)/.exec(change.title)?.[0];
  return {
    ...change,
    ...(enumTitle ? { title: enumTitle, id: `${change.path}:${enumTitle.split(' ')[2]}:${REDACTED}` } : {}),
    ...(change.before === undefined ? {} : { before: REDACTED }),
    ...(change.after === undefined ? {} : { after: REDACTED }),
  };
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

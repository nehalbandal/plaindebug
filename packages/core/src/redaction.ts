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
const labelNames: Record<RedactionCategory, string> = {
  'Sensitive field': 'SECRET',
  'Bearer token': 'TOKEN',
  'API key': 'API_KEY',
  'Private key': 'PRIVATE_KEY',
  Cookie: 'COOKIE',
  'URL credential': 'URL_SECRET',
  Email: 'EMAIL',
  'IPv4 address': 'IP',
  UUID: 'UUID',
  'US SSN': 'SSN',
  'User name': 'USER',
  'Phone number': 'PHONE',
  'Unreadable content': 'CONTENT',
};
const labelText = String.raw`\[(?:REDACTED|(?:${Object.values(labelNames).join('|')})_\d+)\]`;
const startsMaskedPattern = new RegExp(`^${labelText}`);
export const isMasked = (text: string) => startsMaskedPattern.test(text);

// Quotes may be escaped, because logs often hold JSON inside a JSON string.
// Repeats are capped so that long runs of backslashes stay fast.
const quotedPattern = /^(\\{0,7}["'])((?:(?!\1)(?:\\.|[^\\\r\n]))*)\1/;
const quotedOrRestOfLine = String.raw`(?:(\\{0,7}["'])(?:(?!\4)(?:\\.|[^\\\r\n]))*\4|\\{0,7}["'][^\r\n]*)`;
const unquoted = String.raw`(?:(?!\\{1,7}[nrt"'])[^\s"'<>])+`;
const privateKeyPattern = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const cookieHeaderPattern = /(?:(?<![\w-])|(?<=\\[nrt]))((?:set-)?cookie(?:\\{0,7}["'])?\s*:\s*(?:\\{0,7}["'])?)[^\s=;"'\\]{1,1000}=(?:"[^"\r\n]*"|[^\s;"'\\]*)(?:;[ \t]*[^\s=;"'\\]+(?:=(?:"[^"\r\n]*"|[^;"'\\\r\n]*))?)*/gi;
const urlPasswordPattern = /\b([a-z][a-z0-9+.-]{0,20}:\/\/[^\s:/@"'<>]*:)([^\s/"'<>]+)@/gi;
const urlQueryPattern = /([?&])([\w.%-]+)=((?:(?!\\{1,7}[nrt"'])[^\s&#"'<>])+)/g;
// A line such as DB_PASS=two words, as printed by "env". The value can contain spaces.
const envLinePattern = /^([ \t]*(?:export[ \t]+)?)([A-Z][A-Z0-9_]*)(=|:[ \t]+)([^\r\n]+)/gm;
const assignmentPattern = new RegExp(String.raw`(?<![\w.-])()([\w.-]+)(=)(?!=)(?:${quotedOrRestOfLine}|${unquoted})`, 'g');
const quotedKeyPattern = new RegExp(String.raw`(\\{0,7}["'])([\w.-]+)(\1\s*:\s*)(?:${quotedOrRestOfLine}|-?\d[\d.]*)`, 'g');

// A secret in a sentence or in YAML: "the password for maya is hunter2", "client_secret: a1b2c3d4".
const sentencePattern = new RegExp([
  String.raw`((?:(?<![\w-])|(?<=\\[nrt]))[\w-]{0,40}?(password|passwd|passphrase|passcode|pwd|(?:api|access|secret|private)[ _-]?key|secret|token)`,
  String.raw`(?:[ \t]+(?:for|of)(?:[ \t]+[^\s:]{1,60}){1,4}?)?`,
  String.raw`(?:[ \t]+(?:is|was)(?:[ \t]+(?:now|set[ \t]+to))?(?:[ \t]*:)?|[ \t]*[:=])[ \t]*)`,
  String.raw`(?:(\\{0,7}["'\x60])((?:(?!\3)[^\\\r\n]){1,200})\3|(${unquoted}))`,
].join(''), 'gi');
// What often follows these words without being a secret: "8-character", "base64", "$PASSWORD", "getToken()".
const notSecretPattern = /^(?:\d+-[a-z]+|\d+(?:st|nd|rd|th|bits?|bytes?|chars?|ms|s|min|h|d|days?)|(?:base64|sha-?\d|md5|utf-?\d|oauth|argon2|hs\d|rs\d|es\d|x\.?509|v\d).*|\$\{?\w+\}?|%.*|[{<[(*].*|.*\(.*|(?:https?|file):.*|(?:process|os|env|self|this|config)\..*)$/i;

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

// The name in "C:\Users\maya", "/Users/maya" or "/home/maya". A web address such as
// "example.com/home/about" or "/v2/Users/42" has a word right before it, so it is left alone.
const pathBreak = String.raw`(?:\\{1,8}|/)`;
const homeFolder = [
  String.raw`(?:(?<![A-Za-z0-9])[A-Za-z]:|(?<![\w.])/(?:mnt/)?[A-Za-z]|(?<![\w.%}-]))${pathBreak}Users${pathBreak}`,
  String.raw`(?<![\w.%}-])/home/`,
].join('|');
// Accounts that many computers share, and stand-ins for a name.
const sharedAccounts = 'Public|Default|All Users|Shared|shared|runner|runneradmin|ubuntu|ec2-user|node|vscode|linuxbrew|root|[Uu]ser|[Uu]sername|you';
const nameText = String.raw`[^\\/:*?"'<>|\s,;()[\]{}$%&=#\x60~]+`;
const notShared = String.raw`(?!(?:${sharedAccounts})(?![\w-]))`;
// The start of a line of "ls -l", up to the owner.
const listedFile = String.raw`(?<![\w-])[-dl][r-][w-][xsS-][r-][w-][xsS-][r-][w-][xtT-][.+@]?\s+\d+\s+`;
const userNamePattern = new RegExp([
  // Windows names can contain spaces. Only a following "\" shows where such a name ends.
  String.raw`(?<=(?:${homeFolder}))${notShared}(?:${nameText}(?: ${nameText}){1,2}(?=\\)|${nameText}(?<!\.))`,
  // Claude Code names its project folders after the path, with "-" for every other character.
  String.raw`(?<=projects${pathBreak}(?:[A-Za-z]-)?-(?:Users|home)-)${notShared}[^\W_]+`,
  // The owner of a file, and the group when it has the same name. Looking for a letter first
  // keeps long runs of spaces fast.
  String.raw`(?=[A-Za-z])(?<=${listedFile})${notShared}[A-Za-z][\w.-]*(?=\s)`,
  String.raw`(?=[A-Za-z])(?<=${listedFile}([A-Za-z][\w.-]*)\s+)${notShared}\1(?=\s)`,
].join('|'), 'g');

const piiPatterns: { category: RedactionCategory; pattern: RegExp }[] = [
  { category: 'User name', pattern: userNamePattern },
  // "git@github.com" is the login every Git server uses, not a person. The part before
  // the "@" is capped so that long runs such as "a-a-a-a" stay fast.
  { category: 'Email', pattern: /(?:(?<!\\(?=[nrt]))\b|(?<=\\[nrt]))(?!git@)[A-Z0-9._%+-]{1,256}@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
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
  'User name',
  'Unreadable content',
];

type Counts = Partial<Record<RedactionCategory, number>>;

/** Gives a hidden value its replacement. Without one, every value becomes `[REDACTED]`. */
export type Labeler = (category: RedactionCategory, value: JsonValue) => string;

interface Tally {
  counts: Counts;
  label?: Labeler;
}

/** Numbers each different value, so that the same value gets the same label everywhere. */
export function createLabeler(isTaken: (label: string) => boolean) {
  const byValue = new Map<string, string>();
  const issued = new Map<string, RedactionCategory>();
  const last: Counts = {};
  const label: Labeler = (category, value) => {
    // "Bearer abc" in a header and "abc" in a field are the same token.
    const text = typeof value === 'string' ? value.replace(/^Bearer\s+/i, '') : JSON.stringify(value);
    const key = ['Email', 'UUID', 'User name'].includes(category) ? text.toLowerCase() : text;
    const known = byValue.get(key);
    if (known) return known;
    let next: string;
    do {
      last[category] = (last[category] ?? 0) + 1;
      next = `[${labelNames[category]}_${last[category]}]`;
    } while (isTaken(next));
    byValue.set(key, next);
    issued.set(next, category);
    return next;
  };
  return { label, issued };
}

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

function mask(tally: Tally, category: RedactionCategory, value: JsonValue) {
  increment(tally.counts, category);
  return tally.label ? tally.label(category, value) : REDACTED;
}

// Values that log someone in, by names too short or too common to look for everywhere.
const loginNamePattern = /^(?:samlrequest|samlresponse|samlart|wresult|codeverifier|devicecode|usercode|(?:client)?assertion|t?otp(?:code)?|passcode|(?:mfa|sms|authorization|verification|onetime|twofactor)code|.*(?:sessionid|sessid|sessionkey|csrf|xsrf)|x?session|(?:connect)?sid|xauthkey|.*(?:subscription|functions|master)key)$/;

/** Whether the name says that the value logs someone in, such as "SAMLResponse" or "Mcp-Session-Id". */
export function isLoginSecret(key: string, value: string) {
  return value.length >= 4 && !/^(?:true|false|null|undefined)$/i.test(value) && loginNamePattern.test(normalizeKey(key));
}

/** The same for "code" and "state", which are often harmless: "code=404", "state=open". */
export function isRandomLoginValue(key: string, value: string) {
  if (!/^(?:code|state|ticket|relaystate)$/.test(normalizeKey(key)) || /\s/.test(value)) return false;
  return (value.length >= 8 && /[a-z]/i.test(value) && /\d/.test(value))
    || (value.length >= 16 && /[a-z]/.test(value) && /[A-Z]/.test(value));
}

export function isSensitiveText(key: string, value: string) {
  // In a web page, accesskey="z" is a keyboard shortcut.
  if (value.length === 1 && /^accesskey$/i.test(key)) return false;
  // Text has no types, so read "max_tokens=100" as the number it is.
  const isCount = /^\d[\d.,]*$/.test(value) && tokenCountKeyPattern.test(normalizeKey(key));
  return isSensitiveField(key, isCount ? Number.parseFloat(value) : value);
}

function maskAssignedValue(key: string, raw: string, tally: Tally) {
  const quoted = quotedPattern.exec(raw);
  const value = quoted ? quoted[2] : raw;
  if (!value || isMasked(value) || !isSensitiveText(key, value)) return raw;
  const masked = mask(tally, 'Sensitive field', value);
  return quoted ? quoted[1] + masked + raw.slice(quoted[1].length + value.length) : masked;
}

// Most words after "password is" are not a password: "required", "case-sensitive". So a value
// must look like one. That misses a password that is an ordinary word.
function looksSecret(name: string, value: string, isQuoted: boolean, rest: string) {
  const isPassword = /^(?:pass|pwd)/i.test(name);
  if (!/[a-z\d]/i.test(value) || notSecretPattern.test(value)) return false;
  // PWD is also the current folder.
  if (/^pwd$/i.test(name) && /^(?:[\\/~.]|[a-z]:)/i.test(value)) return false;
  if (isPassword && isQuoted) return !jsonSchemaTypePattern.test(value) && !/\s/.test(value);
  // "password is 1234", but not "password is 1234 characters long".
  if (/^\d+$/.test(value)) return isPassword && value.length >= 4 && !/^[ \t]+(?:char|digit|letter|byte|bit|day|time)/i.test(rest);
  const hasDigit = /\d/.test(value) && /[^\d.,:%-]/.test(value);
  if (isPassword) return hasDigit || /[a-z\d][@#$%^&*!+=]+[a-z\d]/i.test(value);
  return hasDigit && value.length >= 8 && !/\s/.test(value);
}

// A loop, because a pattern for this is slow on long runs of the same character.
function trimEnd(text: string, characters: string) {
  let end = text.length;
  while (end > 0 && characters.includes(text[end - 1])) end -= 1;
  return text.slice(0, end);
}

function maskSentence(text: string, tally: Tally) {
  return text.replace(sentencePattern, (
    match: string, before: string, name: string, quote: string | undefined,
    quoted: string | undefined, plain: string | undefined, offset: number,
  ) => {
    // The end of a sentence is not part of the value.
    const value = quoted ?? trimEnd(plain ?? '', '.,;:!?)]}');
    if (!value || isMasked(value)) return match;
    if (!looksSecret(name, value, quoted !== undefined, text.slice(offset + match.length))) return match;
    const start = before.length + (quote?.length ?? 0);
    // "!" and "?" can belong to a password, so hide them with it.
    const length = quoted === undefined ? trimEnd(plain ?? '', '.,;:)]}').length : value.length;
    return match.slice(0, start) + mask(tally, 'Sensitive field', match.slice(start, start + length)) + match.slice(start + length);
  });
}

// Finds secrets by the name next to them: headers, URLs, KEY=value and embedded JSON.
function redactNamedSecrets(text: string, tally: Tally) {
  const maskAssignment = (match: string, before: string, key: string, separator: string) => {
    const prefix = before + key + separator;
    return prefix + maskAssignedValue(key, match.slice(prefix.length), tally);
  };

  const named = text
    .replace(privateKeyPattern, (key: string) => mask(tally, 'Private key', key))
    .replace(cookieHeaderPattern, (match, header: string) => header + mask(tally, 'Cookie', match.slice(header.length)))
    .replace(urlPasswordPattern, (match, before: string, password: string) =>
      isMasked(password) ? match : `${before}${mask(tally, 'URL credential', password)}@`)
    .replace(urlQueryPattern, (match, before: string, key: string, value: string) => {
      const isSigned = /^(key|sig)$|signature$/i.test(key) && value.length >= 16;
      const isLogin = isLoginSecret(key, value) || isRandomLoginValue(key, value);
      if (isMasked(value) || !(isSigned || isLogin || isSensitiveText(key, value))) return match;
      return `${before}${key}=${mask(tally, 'URL credential', value)}`;
    })
    .replace(envLinePattern, maskAssignment)
    .replace(assignmentPattern, maskAssignment)
    .replace(quotedKeyPattern, maskAssignment);
  return maskSentence(named, tally);
}

function redactString(value: string, patterns: typeof credentialPatterns, tally: Tally) {
  let output = redactNamedSecrets(value, tally);
  for (const { category, pattern } of patterns) {
    output = output.replace(pattern, (match: string) => mask(tally, category, match));
  }
  return output;
}

function normalizeKey(key: string) {
  // Of a path such as "/prod/db/password" or "C:\\token-app\\a.md" only the last part is the name.
  const parts = key.split(/[\\/]+/).filter(Boolean);
  const name = parts.length > 2 ? parts[parts.length - 1] : key;
  // A tokenizer is a model setting, not a credential.
  return name.replace(/[^a-z]/gi, '').toLowerCase().replace(/tokenizer/g, '');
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
function redactCookies(value: JsonValue, patterns: typeof credentialPatterns, tally: Tally): JsonValue {
  if (value === null || value === '' || typeof value === 'boolean') return value;
  if (typeof value === 'string' && tally.label && isMasked(value)) return value;
  if (typeof value !== 'object') return mask(tally, 'Cookie', value);
  if (Array.isArray(value)) return value.map((item) => redactCookies(item, patterns, tally));
  const isCookieRecord = 'name' in value && 'value' in value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      isCookieRecord && key !== 'value'
        ? redactValue(child, patterns, tally)
        : redactCookies(child, patterns, tally),
    ]),
  );
}

function redactValue(value: JsonValue, patterns: typeof credentialPatterns, tally: Tally): JsonValue {
  if (typeof value === 'string') return redactString(value, patterns, tally);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, patterns, tally));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        const name = nameOfValue(value, key);
        // Logs also use emails and IDs as names. Only labels keep two such names apart.
        const writtenKey = tally.label ? redactString(key, patterns, tally) : key;
        if (isCookieKey(name) && !isJsonSchema(child)) return [writtenKey, redactCookies(child, patterns, tally)];
        if (isSensitiveField(name, child) || isEncryptedReasoning(key, child, value.type)) {
          if (tally.label) {
            // Leave a file that was already cleaned as it is.
            const isDone = typeof child === 'string' && isMasked(child);
            return [writtenKey, isDone ? child : mask(tally, 'Sensitive field', child)];
          }
          const previousCount = countTotal(tally.counts);
          countPatternMatches(child, patterns, tally.counts);
          if (countTotal(tally.counts) === previousCount) increment(tally.counts, 'Sensitive field');
          return [key, REDACTED];
        }
        // The name says that a value such as "1.2.3.4" is not an IP address.
        if (/version$/i.test(name) && typeof child === 'string' && dottedVersionPattern.test(child)) return [writtenKey, child];
        return [writtenKey, redactValue(child, patterns, tally)];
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
  return result(redactValue(value, patternsFor(options), { counts }), counts);
}

export function redactText(
  value: string,
  options: RedactionOptions = { includePii: true },
): RedactionResult<string> {
  const counts: Counts = {};
  return result(redactString(value, patternsFor(options), { counts }), counts);
}

/** Like `redactJson` and `redactText`, but each different value gets a label of its own. */
export function createLabelRedactor(label: Labeler, options: RedactionOptions) {
  const patterns = patternsFor(options);
  const tally: Tally = { counts: {}, label };
  return {
    json: (value: JsonValue) => redactValue(value, patterns, tally),
    text: (value: string) => redactString(value, patterns, tally),
    /** How many values were hidden so far. */
    total: () => countTotal(tally.counts),
  };
}

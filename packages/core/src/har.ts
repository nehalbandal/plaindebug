import { isLoginSecret, isMasked, isRandomLoginValue, isSensitiveText, type Labeler } from './redaction.ts';
import type { JsonValue } from './types.ts';

// A HAR file is a browser's recording of its network traffic. It is JSON, but most secrets sit
// inside strings: web addresses, forms, web pages and base64. This runs before the usual
// redaction, which then finds everything that is not specific to HAR files.

type JsonRecord = { [key: string]: JsonValue };

interface Context {
  label: Labeler;
  /** The usual redaction of a text. */
  redact: (text: string) => string;
}

const isRecord = (value: JsonValue | undefined): value is JsonRecord =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function isHar(value: JsonValue): value is JsonRecord {
  return isRecord(value) && isRecord(value.log) && Array.isArray(value.log.entries);
}

// Browsers and Node both have these, but core is built without the types of either.
declare const atob: (text: string) => string;
declare const TextDecoder: new (encoding: string, options: { fatal: boolean }) => { decode(bytes: Uint8Array): string };
declare const decodeURIComponent: (text: string) => string;
declare const encodeURIComponent: (text: string) => string;

/** The text behind base64, or undefined when it is a picture or something else we cannot read. */
function decodeBase64(encoded: string): string | undefined {
  try {
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // Text has no control characters other than tabs and line breaks.
    return [...text.slice(0, 5000)].some((character) => character < '\t') || text.includes('\0') ? undefined : text;
  } catch {
    return undefined;
  }
}

function decodeUrl(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

// Labels stay readable in a web address, and the report counts them by how they are written.
const encodeUrl = (text: string) => encodeURIComponent(text).replace(/%5B([A-Z_]+_\d+)%5D/g, '[$1]');

const tagPattern = /<(?:input|meta)\b[^<>]*>/gi;
// Web pages may leave out the quotes around a value.
const tagNamePattern = /\s(?:name|id|property)\s*=\s*(?:\\{0,7}["'])?([^\s"'<>\\]+)/i;
const passwordTagPattern = /\stype\s*=\s*\\{0,7}["']?password/i;
const tagValuePattern = /(\s(?:value|content)\s*=\s*)(?:(\\{0,7}["'])([^"'\\]+)(?=\2)|([^\s"'<>\\]+))/i;
// One part of a form that can also hold files. The headers of a part are never many lines.
const formPartPattern = /(\bname="([^"\r\n]{1,200})"[^\r\n]*(?:\r?\n[^\r\n]+){0,5}\r?\n\r?\n)([^\r\n]+)/g;
const assertionPattern = /<((?:[\w-]{1,40}:)?(?:Encrypted)?Assertion)\b[\s\S]*?(?:<\/\1\s*>|$)/g;
const jsonPairPattern = /((\\{0,7}["'])([\w.-]{1,100})\2\s{0,20}:\s{0,20})(?:(\\{0,7}["'])((?:[^"'\\\r\n]|\\\/)+)\4|(\d{4,}))/g;
const urlPairPattern = /(^|[?&#])([\w.%[\]-]{1,100})=([^\s&#"'<>\\]+)/g;
// Java servers put the session in the path: "/cart;jsessionid=1A2B?page=2".
const pathSessionPattern = /(;jsessionid=)([^\s;/?&#"'<>\\]+)/gi;
const urlPartPattern = /[^\s"'<>\\/?&#=;,(){}]+/g;

function cleanText(text: string, isRequest: boolean, context: Context, depth = 0): string {
  const isSecret = (name: string, value: string) => !isMasked(value)
    && (isLoginSecret(name, value) || isSensitiveText(name, value) || (isRequest && isRandomLoginValue(name, value)));
  const hide = (value: string) => context.label('Sensitive field', value);

  return text
    .replace(tagPattern, (tag: string) => {
      const name = tagNamePattern.exec(tag)?.[1] ?? '';
      return tag.replace(tagValuePattern, (
        match: string, before: string, quote: string | undefined, quoted: string | undefined, plain: string | undefined,
      ) => {
        const value = quoted ?? plain ?? '';
        const isHidden = isSecret(name, value) || (passwordTagPattern.test(tag) && !isMasked(value));
        return isHidden ? before + (quote ?? '') + hide(value) : match;
      });
    })
    .replace(assertionPattern, (assertion: string) => hide(assertion))
    .replace(formPartPattern, (match: string, before: string, name: string, value: string) =>
      isSecret(name, value) ? before + hide(value) : match)
    .replace(jsonPairPattern, (
      match: string, before: string, keyQuote: string, name: string,
      quote: string | undefined, value: string | undefined, digits: string | undefined,
    ) => {
      const plain = digits ?? (value as string).replace(/\\\//g, '/');
      if (!isSecret(name, plain)) return match;
      return before + (quote ?? keyQuote) + hide(plain) + (quote ?? keyQuote);
    })
    .replace(pathSessionPattern, (match: string, before: string, value: string) =>
      isMasked(value) ? match : before + hide(value))
    .replace(urlPairPattern, (match: string, before: string, name: string, value: string) => {
      const [plainName, plain] = [decodeUrl(name), decodeUrl(value)];
      // In a web address a "code" is a login code, whichever way it travels.
      const isCode = isRandomLoginValue(plainName, plain) && !isMasked(plain);
      return isCode || isSecret(plainName, plain) ? `${before}${name}=${hide(plain)}` : match;
    })
    // "maya%40example.com", or a whole address inside another one.
    .replace(urlPartPattern, (part: string) => {
      if (depth > 3 || !/%[\da-f]{2}/i.test(part)) return part;
      const plain = decodeUrl(part);
      if (plain === part) return part;
      const cleaned = context.redact(cleanText(plain, isRequest, context, depth + 1));
      return cleaned === plain ? part : encodeUrl(cleaned);
    });
}

function cleanBase64(encoded: string, isRequest: boolean, context: Context) {
  const text = decodeBase64(encoded);
  return text === undefined
    ? context.label('Unreadable content', encoded)
    : cleanText(text, isRequest, context);
}

function cleanNode(node: JsonValue, isRequest: boolean, context: Context): JsonValue {
  if (typeof node === 'string') return cleanText(node, isRequest, context);
  if (Array.isArray(node)) return node.map((item) => cleanNode(item, isRequest, context));
  if (!isRecord(node)) return node;

  // Headers, address parameters and form fields are lists of { name, value }.
  if (typeof node.name === 'string' && typeof node.value === 'string') {
    if (/^(?:set-)?cookie$/i.test(node.name)) return node;
    const value = decodeUrl(node.value);
    if (!isMasked(value) && (isLoginSecret(node.name, value) || isRandomLoginValue(node.name, value))) {
      return { ...node, value: context.label('Sensitive field', value) };
    }
  }
  // The body of an answer.
  if (node.encoding === 'base64' && typeof node.text === 'string' && node.text) {
    const { encoding: _encoding, ...rest } = node;
    return { ...rest, text: cleanBase64(node.text, isRequest, context) };
  }
  // Chrome writes a WebSocket message that is not text as base64, with opcode 2.
  if (node.opcode === 2 && typeof node.data === 'string' && node.data && !isMasked(node.data)) {
    return { ...node, data: cleanBase64(node.data, isRequest, context) };
  }
  return Object.fromEntries(Object.entries(node).map(([key, child]) =>
    // The usual redaction knows cookies.
    [key, key === 'cookies' ? child : cleanNode(child, isRequest || key === 'request', context)]));
}

/** Hides the secrets that only HAR files hold in this form, and opens base64 so that it can be checked. */
export function cleanHar(har: JsonValue, context: Context): JsonValue {
  return cleanNode(har, false, context);
}

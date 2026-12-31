import type { JsonValue, SchemaRole } from './types.ts';

// A response schema says in what shape an AI must answer ("structured outputs"). Code reads the
// answer, so it breaks like an output: when it guarantees less.

type JsonObject = { [key: string]: JsonValue };

const isRecord = (value: JsonValue | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const without = (record: JsonObject, name: string): JsonObject =>
  Object.fromEntries(Object.entries(record).filter(([key]) => key !== name));

interface ResponseFormat {
  schema: JsonObject;
  /** `name` and `description`, which the AI also gets to see. */
  notes: JsonObject;
  /** Whether the provider holds the AI to the schema. Only OpenAI has this setting. */
  strict?: boolean;
  /** The request around the format. Missing when the file holds only the format. */
  rest?: JsonObject;
}

// OpenAI Chat Completions nests the details in `json_schema`. OpenAI Responses and Anthropic do not.
function readFormat(format: JsonValue | undefined): ResponseFormat | undefined {
  if (!isRecord(format) || format.type !== 'json_schema') return undefined;
  const details = isRecord(format.json_schema) ? format.json_schema : format;
  if (!isRecord(details.schema)) return undefined;
  const { name, description } = details;
  return {
    schema: details.schema,
    notes: { ...(name === undefined ? {} : { name }), ...(description === undefined ? {} : { description }) },
    // OpenAI requires a name, and Anthropic has none.
    ...(typeof name === 'string' ? { strict: details.strict === true } : {}),
  };
}

function findFormat(document: JsonValue | undefined): ResponseFormat | undefined {
  if (!isRecord(document)) return undefined;
  const own = readFormat(document);
  if (own) return own;
  // "output_format" is the older Anthropic name.
  for (const key of ['response_format', 'output_format']) {
    const format = readFormat(document[key]);
    if (format) return { ...format, rest: without(document, key) };
  }
  for (const key of ['text', 'output_config']) {
    const parent = document[key];
    const format = isRecord(parent) ? readFormat(parent.format) : undefined;
    if (!format) continue;
    const others = without(parent as JsonObject, 'format');
    const rest = without(document, key);
    return { ...format, rest: Object.keys(others).length ? { ...rest, [key]: others } : rest };
  }
  return undefined;
}

const schemaTypes = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null'];

function isPlainSchema(document: JsonValue | undefined): document is JsonObject {
  if (!isRecord(document)) return false;
  const types = Array.isArray(document.type) ? document.type : [document.type];
  return types.every((type) => typeof type === 'string' && schemaTypes.includes(type))
    || isRecord(document.properties) || typeof document.$ref === 'string'
    || Array.isArray(document.anyOf) || Array.isArray(document.oneOf) || Array.isArray(document.allOf);
}

/**
 * Says what two files hold. `response` when a provider's request format shows it, and `unclear`
 * for plain JSON Schemas: nothing in them says whether they describe an input or an answer.
 */
export function findSchemaRole(baseline: JsonValue | undefined, candidate: JsonValue | undefined): SchemaRole {
  if (findFormat(baseline) || findFormat(candidate)) return 'response';
  return isPlainSchema(baseline) || isPlainSchema(candidate) ? 'unclear' : 'other';
}

export interface ResponsePair {
  before?: ResponseFormat;
  after?: ResponseFormat;
}

/** Finds the response schemas to compare. With `isResponse`, plain schemas count as well. */
export function findResponseSchemas(
  baseline: JsonValue,
  candidate: JsonValue,
  isResponse = false,
): ResponsePair | undefined {
  const role = findSchemaRole(baseline, candidate);
  if (role !== 'response' && !(isResponse && role === 'unclear')) return undefined;
  const read = (document: JsonValue) =>
    findFormat(document) ?? (isPlainSchema(document) ? { schema: document, notes: {} } : undefined);
  return { before: read(baseline), after: read(candidate) };
}

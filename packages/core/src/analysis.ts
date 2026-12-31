import { hasSensitiveKey } from './redaction.ts';
import { findResponseSchemas, type ResponsePair } from './responseSchema.ts';
import { findRejectedSchemas } from './toolList.ts';
import type { DiffChange, DiffOptions, JsonValue } from './types.ts';

const isRecord = (value: JsonValue | undefined): value is {
  [key: string]: JsonValue;
} => value !== null && typeof value === 'object' && !Array.isArray(value);

const displayPath = (parts: string[]) => parts.length ? parts.join('.') : '$';
const stableString = (value: JsonValue | undefined) => JSON.stringify(value);

// MCP and Anthropic tools have `name`, OpenAI tools nest it in `function`, and
// built-in tools such as { type: 'web_search' } only have a type.
export function toolName(tool: JsonValue): string | undefined {
  if (!isRecord(tool)) return undefined;
  const source = isRecord(tool.function) ? tool.function : tool;
  if (typeof source.name === 'string') return source.name;
  return typeof tool.type === 'string' ? tool.type : undefined;
}

const toolKeys = ['function', 'inputSchema', 'input_schema', 'outputSchema', 'parameters'];
const inputSchemaKeys = ['inputSchema', 'input_schema', 'parameters'];

export function isToolArray(path: string[], oldValue: JsonValue[], newValue: JsonValue[]) {
  const all = [...oldValue, ...newValue];
  const isToolList = path[path.length - 1] === 'tools'
    // A bare array counts only if something in it looks like a tool.
    || (path.length === 0 && all.some((item) => isRecord(item) && toolKeys.some((key) => key in item)));
  return isToolList && [oldValue, newValue].every((list) => {
    const names = list.map(toolName);
    return !names.includes(undefined) && new Set(names).size === names.length;
  });
}

// Inputs break callers when they accept less; outputs break readers when they guarantee less.
// Response schemas are compared under this name, whatever the file calls them.
const responseRoot = 'responseSchema';
const isResponsePath = (path: string[]) => path[0] === responseRoot;

export function isOutputPath(path: string[]) {
  return isResponsePath(path) || path.some((part, index) =>
    part === 'outputSchema' && path[index - 1] !== 'properties' && path[index - 1] !== 'tools');
}

// In JSON Schema every integer is also a number.
function allowsType(types: Set<JsonValue>, type: JsonValue) {
  return types.has(type) || (type === 'integer' && types.has('number'));
}

function emptyKeywordValue(keyword: string, present: JsonValue): JsonValue | undefined {
  if (keyword === 'required' && Array.isArray(present)) return [];
  if (keyword === 'properties' && isRecord(present)) return {};
  return undefined;
}

const lowerBounds = ['minimum', 'exclusiveMinimum', 'minLength', 'minItems', 'minProperties'];
const upperBounds = ['maximum', 'exclusiveMaximum', 'maxLength', 'maxItems', 'maxProperties'];

// Values under these keys are data or notes, not schema rules.
const dataKeys = ['default', 'examples', 'example', 'const', '_meta', 'annotations'];

function isData(path: string[]) {
  return path.some((part, index) => dataKeys.includes(part) && path[index - 1] !== 'properties');
}

const isType = (value: JsonValue | undefined) => typeof value === 'string'
  || (Array.isArray(value) && value.every((item) => typeof item === 'string'));

// Pairs where every value of the first format is also a value of the second.
const widerFormats: Record<string, string[]> = {
  uri: ['uri-reference', 'iri', 'iri-reference'],
  'uri-reference': ['iri-reference'],
  iri: ['iri-reference'],
  email: ['idn-email'],
  hostname: ['idn-hostname'],
  int32: ['int64'],
  float: ['double'],
};

function limitChange(
  keyword: string,
  before: JsonValue | undefined,
  after: JsonValue | undefined,
): 'added' | 'removed' | 'tightened' | 'loosened' | undefined {
  if (keyword === 'uniqueItems') {
    if ((before === true) === (after === true)) return undefined;
    return after === true ? 'added' : 'removed';
  }
  if (keyword === 'multipleOf' && typeof before === 'number' && typeof after === 'number') {
    if (before === after) return undefined;
    // Every old value stays valid only if the old step is a multiple of the new one.
    const ratio = before / after;
    return Math.abs(ratio - Math.round(ratio)) < 1e-9 ? 'loosened' : 'tightened';
  }
  if (keyword === 'format' && typeof before === 'string' && typeof after === 'string') {
    if (before === after) return undefined;
    return Object.hasOwn(widerFormats, before) && widerFormats[before].includes(after) ? 'loosened' : 'tightened';
  }
  const isLower = lowerBounds.includes(keyword);
  const isBound = isLower || upperBounds.includes(keyword);
  const isText = keyword === 'pattern' || keyword === 'format';
  if (!isBound && !isText && keyword !== 'multipleOf') return undefined;
  const expected = isText ? 'string' : 'number';
  if (before === undefined) return typeof after === expected ? 'added' : undefined;
  if (after === undefined) return typeof before === expected ? 'removed' : undefined;
  // Whether one pattern is stricter than another cannot be decided reliably.
  if (typeof before !== 'number' || typeof after !== 'number' || before === after) return undefined;
  return (after > before) === isLower ? 'tightened' : 'loosened';
}

// Keywords whose presence limits what is allowed, so adding or removing one is not just a new key.
function restrictionChange(
  keyword: string,
  schema: { [key: string]: JsonValue },
  before: JsonValue | undefined,
  after: JsonValue | undefined,
  path: string[],
): Pick<DiffChange, 'category' | 'title'> | undefined {
  if (isData(path)) return undefined;
  const isOutput = isOutputPath(path);

  if (keyword === 'enum') {
    if (before === undefined) {
      return { category: isOutput ? 'additive' : 'breaking', title: 'Allowed values restricted' };
    }
    if (after === undefined) return { category: 'additive', title: 'Allowed values no longer restricted' };
  }
  if (keyword === 'type' && (before === undefined) !== (after === undefined) && isType(before ?? after)) {
    // Tool arguments are always an object, so saying so changes nothing.
    const parent = path[path.length - 2] ?? '';
    if ((before ?? after) === 'object' && ('properties' in schema || inputSchemaKeys.includes(parent))) {
      return undefined;
    }
    if (before === undefined) {
      return isOutput
        ? { category: 'additive', title: 'Output type now guaranteed' }
        : { category: 'breaking', title: 'Accepted type restricted' };
    }
    return isOutput
      ? { category: 'breaking', title: 'Output type no longer guaranteed' }
      : { category: 'additive', title: 'Accepted type no longer restricted' };
  }
  if (unionKeys.includes(keyword) && (before === undefined) !== (after === undefined) && Array.isArray(before ?? after)) {
    if (before === undefined) {
      return { category: isOutput ? 'additive' : 'breaking', title: `${isOutput ? 'Output' : 'Accepted'} options restricted` };
    }
    return {
      category: isOutput ? 'breaking' : 'additive',
      title: `${isOutput ? 'Output' : 'Accepted'} options no longer restricted`,
    };
  }
  if (keyword === 'additionalProperties' && !isOutput) {
    if (after === false && before !== false) {
      return { category: 'breaking', title: 'Extra properties no longer allowed' };
    }
    if (before === false && after !== false) {
      return { category: 'additive', title: 'Extra properties now allowed' };
    }
    const wasOpen = before === undefined || before === true;
    const isOpen = after === undefined || after === true;
    const isSchema = (value: JsonValue | undefined) => isRecord(value) && Object.keys(value).length > 0;
    if (wasOpen && isSchema(after)) return { category: 'breaking', title: 'Extra properties now restricted' };
    if (isOpen && isSchema(before)) {
      return { category: 'additive', title: 'Extra properties no longer restricted' };
    }
  }
  const limit = limitChange(keyword, before, after);
  if (limit) {
    const tighter = limit === 'added' || limit === 'tightened';
    return { category: tighter && !isOutput ? 'breaking' : 'additive', title: `Limit ${limit}: ${keyword}` };
  }
  return undefined;
}

export const canonical = (value: JsonValue): string => JSON.stringify(value, (_key, child: JsonValue) =>
  isRecord(child) ? Object.fromEntries(Object.entries(child).sort(([a], [b]) => (a < b ? -1 : 1))) : child);

// What an anyOf/oneOf option is, ignoring the limits that may change between versions.
function optionKind(option: JsonValue): string {
  if (!isRecord(option)) return canonical(option);
  const tags = isRecord(option.properties)
    ? Object.entries(option.properties).flatMap(([name, schema]) =>
      isRecord(schema) && schema.const !== undefined ? [[name, schema.const]] : [])
    : [];
  return canonical([option.type ?? null, option.$ref ?? null, option.const ?? null, option.title ?? null, tags]);
}

function compareOptions(oldValue: JsonValue[], newValue: JsonValue[], path: string[], changes: DiffChange[]) {
  const isOutput = isOutputPath(path);
  let removed = [...oldValue.keys()];
  let added = [...newValue.keys()];
  const pairs: [number, number][] = [];
  const match = (identity: (option: JsonValue) => string) => {
    removed = removed.filter((oldIndex) => {
      const found = added.findIndex((index) => identity(newValue[index]) === identity(oldValue[oldIndex]));
      if (found < 0) return true;
      pairs.push([oldIndex, added[found]]);
      added.splice(found, 1);
      return false;
    });
  };
  match(canonical);
  match(optionKind);
  // A single option on each side is the same option, edited.
  if (removed.length === 1 && added.length === 1) {
    pairs.push([removed[0], added[0]]);
    removed = [];
    added = [];
  }

  for (const [oldIndex, newIndex] of pairs) {
    compareValue(oldValue[oldIndex], newValue[newIndex], [...path, `[${newIndex}]`], changes);
  }
  for (const index of removed) {
    changes.push({
      id: `${displayPath(path)}:${index}:option-removed`,
      category: isOutput ? 'additive' : 'breaking',
      path: `${displayPath(path)}[${index}]`,
      title: `${isOutput ? 'Output' : 'Accepted'} option removed`,
      before: oldValue[index],
    });
  }
  for (const index of added) {
    changes.push({
      id: `${displayPath(path)}:${index}:option-added`,
      category: isOutput ? 'breaking' : 'additive',
      path: `${displayPath(path)}[${index}]`,
      title: `${isOutput ? 'Output' : 'Accepted'} option added`,
      after: newValue[index],
    });
  }
}

const unionKeys = ['anyOf', 'oneOf'];
const constraintKeys = [
  'type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', '$ref',
  'pattern', 'format', 'multipleOf', 'uniqueItems', ...lowerBounds, ...upperBounds,
];

// A schema can gain or lose an anyOf wrapper: { type: 'string' } and
// { anyOf: [{ type: 'string' }, { type: 'null' }] } differ by one option.
// Compares those as option lists and returns what is left to compare key by key.
function compareUnions(
  oldSchema: { [key: string]: JsonValue },
  newSchema: { [key: string]: JsonValue },
  path: string[],
  changes: DiffChange[],
): [{ [key: string]: JsonValue }, { [key: string]: JsonValue }] {
  const unionKey = (schema: { [key: string]: JsonValue }) => unionKeys.find((key) => Array.isArray(schema[key]));
  const oldKey = unionKey(oldSchema);
  const newKey = unionKey(newSchema);
  if (oldKey === newKey) return [oldSchema, newSchema];

  const pick = (schema: { [key: string]: JsonValue }, keep: (key: string) => boolean) =>
    Object.fromEntries(Object.entries(schema).filter(([key]) => keep(key)));
  const isConstraint = (key: string) => constraintKeys.includes(key);

  if (oldKey && newKey) {
    compareOptions(oldSchema[oldKey] as JsonValue[], newSchema[newKey] as JsonValue[], [...path, newKey], changes);
    return [pick(oldSchema, (key) => key !== oldKey), pick(newSchema, (key) => key !== newKey)];
  }

  const key = (oldKey ?? newKey) as string;
  const union = oldKey ? oldSchema : newSchema;
  const plain = oldKey ? newSchema : oldSchema;
  // With constraints beside the union, or none to wrap, it is a plain addition or removal.
  if (Object.keys(union).some(isConstraint) || !Object.keys(plain).some(isConstraint)) {
    return [oldSchema, newSchema];
  }
  const single = [pick(plain, isConstraint)];
  const options = union[key] as JsonValue[];
  compareOptions(oldKey ? options : single, newKey ? options : single, [...path, key], changes);
  const rest = (schema: { [key: string]: JsonValue }) =>
    pick(schema, (name) => name !== key && !isConstraint(name));
  return [rest(oldSchema), rest(newSchema)];
}

const maxExpandedRefs = 1000;
const schemaKeys = [...inputSchemaKeys, 'outputSchema'];
const definitionKeys = ['$defs', 'definitions'];

const toPointer = (parts: string[]) =>
  ['#', ...parts.map((part) => part.replace(/~/g, '~0').replace(/\//g, '~1'))].join('/');

const isAnchorKey = (key: string, value: JsonValue) =>
  key === '$anchor' || (key === '$id' && typeof value === 'string' && value.startsWith('#'));

// Turns a reference to a named anchor, such as "#User", into the pointer to where it is.
export function findAnchor(node: JsonValue, ref: string, parts: string[] = []): string | undefined {
  if (node === null || typeof node !== 'object' || isData(parts)) return undefined;
  if (isRecord(node) && parts[parts.length - 1] !== 'properties'
    && (node.$anchor === ref.slice(1) || node.$id === ref)) return toPointer(parts);
  for (const [key, child] of Object.entries(node)) {
    const found = findAnchor(child, ref, [...parts, key]);
    if (found) return found;
  }
  return undefined;
}

// Combines two schemas that must both hold. Returns undefined when one schema cannot say the same.
function joinSchemas(
  first: { [key: string]: JsonValue },
  second: { [key: string]: JsonValue },
): { [key: string]: JsonValue } | undefined {
  // additionalProperties and patternProperties only see the properties written beside them.
  const restrictsNames = (a: { [key: string]: JsonValue }, b: { [key: string]: JsonValue }) =>
    (a.patternProperties !== undefined || (a.additionalProperties ?? true) !== true)
    && isRecord(b.properties)
    && Object.keys(b.properties).some((name) => !isRecord(a.properties) || !Object.hasOwn(a.properties, name));
  if (restrictsNames(first, second) || restrictsNames(second, first)) return undefined;

  const joined = new Map(Object.entries(first));
  for (const [key, value] of Object.entries(second)) {
    const current = joined.get(key);
    if (current === undefined || canonical(current) === canonical(value)) {
      joined.set(key, value);
    } else if (key === 'properties' && isRecord(current) && isRecord(value)) {
      const properties = new Map(Object.entries(current));
      for (const [name, schema] of Object.entries(value)) {
        const other = properties.get(name);
        const both = other === undefined ? schema
          : isRecord(other) && isRecord(schema) ? joinSchemas(other, schema)
            : canonical(other) === canonical(schema) ? schema : undefined;
        if (both === undefined) return undefined;
        properties.set(name, both);
      }
      joined.set(key, Object.fromEntries(properties));
    } else if (key === 'items' && isRecord(current) && isRecord(value)) {
      const items = joinSchemas(current, value);
      if (!items) return undefined;
      joined.set(key, items);
    } else if (key === 'required' && Array.isArray(current) && Array.isArray(value)) {
      joined.set(key, [...new Set([...current, ...value])]);
    } else if (key === 'type' || key === 'enum') {
      const a = new Set(Array.isArray(current) ? current : [current]);
      const b = new Set(Array.isArray(value) ? value : [value]);
      const allows = key === 'type' ? allowsType : (set: Set<JsonValue>, item: JsonValue) => set.has(item);
      const shared = [...new Set([...a, ...b])].filter((item) => allows(a, item) && allows(b, item));
      if (!shared.length) return undefined;
      joined.set(key, key === 'type' && shared.length === 1 ? shared[0] : shared);
    } else if (typeof current === 'number' && typeof value === 'number' && lowerBounds.includes(key)) {
      joined.set(key, Math.max(current, value));
    } else if (typeof current === 'number' && typeof value === 'number' && upperBounds.includes(key)) {
      joined.set(key, Math.min(current, value));
    } else if (key === 'uniqueItems') {
      joined.set(key, current === true || value === true);
    } else if (!['description', 'title', 'default', 'examples'].includes(key)) {
      // For these notes the first one, written outside allOf or earliest in it, wins.
      return undefined;
    }
  }
  return Object.fromEntries(joined);
}

function joinAllOf(schema: { [key: string]: JsonValue }): { [key: string]: JsonValue } {
  const { allOf, ...rest } = schema;
  if (!Array.isArray(allOf)) return schema;
  let joined: { [key: string]: JsonValue } = rest;
  for (const part of allOf) {
    const next = isRecord(part) ? joinSchemas(joined, part) : undefined;
    if (!next) return schema;
    joined = next;
  }
  return joined;
}

export function resolvePointer(root: JsonValue, ref: string): JsonValue | undefined {
  if (ref !== '#' && !ref.startsWith('#/')) return undefined;
  let node: JsonValue | undefined = root;
  for (const part of ref.split('/').slice(1)) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    node = node !== null && typeof node === 'object' && Object.hasOwn(node, key)
      ? (node as { [key: string]: JsonValue })[key]
      : undefined;
  }
  return node;
}

// Writes every local $ref out in full, so that where a schema is defined does not matter.
// Recursive references stay as they are. A definition is dropped only once it has been
// written out in place, so that nothing goes uncompared.
function expandSchema(schema: JsonValue): JsonValue {
  let expanded = 0;
  const recursive = new Set<string>();
  const inlined = new Set<string>();

  const walk = (node: JsonValue, path: string[], seen: string[]): JsonValue => {
    if (Array.isArray(node)) return node.map((item, index) => walk(item, [...path, `[${index}]`], seen));
    if (!isRecord(node) || isData(path)) return node;
    const isNameMap = path[path.length - 1] === 'properties';
    const entries = Object.entries(node)
      .filter(([key, child]) => isNameMap
        || (!isAnchorKey(key, child) && (path.length > 0 || !definitionKeys.includes(key))))
      .map(([key, child]) => [key, walk(child, [...path, key], seen)]);
    const written: { [key: string]: JsonValue } = Object.fromEntries(entries);
    const { $ref: ref, ...siblings } = written;
    if (isNameMap) return written;
    if (typeof ref !== 'string') return joinAllOf(written);

    const pointer = ref === '#' || ref.startsWith('#/') ? ref
      : ref.startsWith('#') ? findAnchor(schema, ref) : undefined;
    const target = pointer ? resolvePointer(schema, pointer) : undefined;
    if (!pointer || !isRecord(target)) return joinAllOf(written);
    if (pointer === '#' || seen.includes(pointer)) {
      recursive.add(pointer);
      return joinAllOf(written);
    }
    expanded += 1;
    if (expanded > maxExpandedRefs) return written;
    inlined.add(pointer);
    const resolved = walk(target, path, [...seen, pointer]) as { [key: string]: JsonValue };
    const merged: { [key: string]: JsonValue } = { ...resolved, ...siblings };
    if (isRecord(resolved.properties) && isRecord(siblings.properties)) {
      merged.properties = { ...resolved.properties, ...siblings.properties };
    }
    if (Array.isArray(resolved.required) && Array.isArray(siblings.required)) {
      merged.required = [...new Set([...resolved.required, ...siblings.required])];
    }
    return joinAllOf(merged);
  };

  const result = walk(schema, [], []);
  // Too large to write out: compare it as written.
  if (expanded > maxExpandedRefs) return schema;
  if (!isRecord(result) || !isRecord(schema)) return result;
  for (const key of definitionKeys) {
    const definitions = schema[key];
    if (!isRecord(definitions)) continue;
    const remaining = Object.entries(definitions).flatMap(([name, definition]) => {
      const ref = toPointer([key, name]);
      if (inlined.has(ref) && !recursive.has(ref)) return [];
      return [[name, walk(definition, [key, name], [ref])]];
    });
    if (remaining.length) result[key] = Object.fromEntries(remaining);
  }
  return result;
}

// In a tool list each tool's schema resolves references against itself.
function expandRefs(document: JsonValue): JsonValue {
  let hasToolSchema = false;
  const walk = (node: JsonValue): JsonValue => {
    if (Array.isArray(node)) return node.map(walk);
    if (!isRecord(node)) return node;
    return Object.fromEntries(Object.entries(node).map(([key, child]) => {
      if (schemaKeys.includes(key) && typeof node.name === 'string' && isRecord(child)) {
        hasToolSchema = true;
        return [key, expandSchema(child)];
      }
      return [key, walk(child)];
    }));
  };
  const result = walk(document);
  return hasToolSchema ? result : expandSchema(document);
}

function compareArray(
  oldValue: JsonValue[],
  newValue: JsonValue[],
  path: string[],
  changes: DiffChange[],
  oldPropertyNames?: Set<string>,
  newProperties?: { [key: string]: JsonValue },
) {
  const key = path[path.length - 1];
  const isOutput = isOutputPath(path);
  if ((key === 'anyOf' || key === 'oneOf') && path[path.length - 2] !== 'properties' && !isData(path)) {
    compareOptions(oldValue, newValue, path, changes);
    return;
  }
  if (key === 'required' || key === 'enum') {
    const oldItems = new Set(oldValue.map(stableString));
    const newItems = new Set(newValue.map(stableString));
    for (const item of oldValue) {
      if (!newItems.has(stableString(item))) {
        // Providers want every field listed as required, so a removed field would count twice.
        if (
          key === 'required' && isResponsePath(path)
          && oldPropertyNames?.has(String(item))
          && newProperties !== undefined && !Object.hasOwn(newProperties, String(item))
        ) continue;
        changes.push({
          id: `${displayPath(path)}:removed:${stableString(item)}`,
          category: (key === 'required') === isOutput ? 'breaking' : 'additive',
          path: displayPath(path),
          title: key === 'required'
            ? `${isOutput ? 'No longer guaranteed' : 'No longer required'}: ${String(item)}`
            : `Enum value removed: ${String(item)}`,
          before: item,
        });
      }
    }
    for (const item of newValue) {
      if (!oldItems.has(stableString(item))) {
        if (
          key === 'required'
          && newProperties !== undefined && Object.hasOwn(newProperties, String(item))
          && !oldPropertyNames?.has(String(item))
        ) continue;
        const property = key === 'required' && !isOutput ? newProperties?.[String(item)] : undefined;
        const hasDefault = isRecord(property) && property.default !== undefined;
        changes.push({
          id: `${displayPath(path)}:added:${stableString(item)}`,
          category: key === 'required' && !isOutput && !hasDefault ? 'breaking' : 'additive',
          path: displayPath(path),
          title: key === 'required'
            ? `${isOutput ? 'Now guaranteed' : 'Newly required'}${hasDefault ? ' with default' : ''}: ${String(item)}`
            : `Enum value added: ${String(item)}`,
          after: item,
        });
      }
    }
    return;
  }

  if (isToolArray(path, oldValue, newValue)) {
    const byName = (list: JsonValue[]) => new Map(list.map((tool) => [toolName(tool) as string, tool]));
    const oldTools = byName(oldValue);
    const newTools = byName(newValue);
    // Name a bare array `tools` so that paths read the same as a tools/list result.
    const toolsPath = path.length ? path : ['tools'];
    for (const [name, tool] of oldTools) {
      const newTool = newTools.get(name);
      if (newTool === undefined) {
        changes.push({
          id: `${displayPath(toolsPath)}:${name}:removed`,
          category: 'breaking',
          path: `${displayPath(toolsPath)}.${name}`,
          title: `Tool removed: ${name}`,
          before: tool,
        });
      } else {
        compareValue(tool, newTool, [...toolsPath, name], changes);
      }
    }
    for (const [name, tool] of newTools) {
      if (!oldTools.has(name)) {
        changes.push({
          id: `${displayPath(toolsPath)}:${name}:added`,
          category: 'additive',
          path: `${displayPath(toolsPath)}.${name}`,
          title: `Tool added: ${name}`,
          after: tool,
        });
      }
    }
    return;
  }

  const count = Math.max(oldValue.length, newValue.length);
  for (let index = 0; index < count; index += 1) {
    if (index >= oldValue.length) {
      changes.push({
        id: `${displayPath(path)}:${index}:added`,
        category: 'metadata',
        path: `${displayPath(path)}[${index}]`,
        title: 'Array item added',
        after: newValue[index],
      });
    } else if (index >= newValue.length) {
      changes.push({
        id: `${displayPath(path)}:${index}:removed`,
        category: 'metadata',
        path: `${displayPath(path)}[${index}]`,
        title: 'Array item removed',
        before: oldValue[index],
      });
    } else {
      compareValue(oldValue[index], newValue[index], [...path, `[${index}]`], changes);
    }
  }
}

// A change holds a value without its key, so note here whether the key says it is secret.
function markSensitive(
  oldRecord: { [key: string]: JsonValue },
  newRecord: { [key: string]: JsonValue },
  key: string,
  changes: DiffChange[],
) {
  if (!hasSensitiveKey(oldRecord, key) && !hasSensitiveKey(newRecord, key)) return;
  for (const change of changes) change.sensitive = true;
}

// Removing the default from a required input means callers can no longer leave it out.
function compareDefaults(
  oldSchema: { [key: string]: JsonValue },
  newSchema: { [key: string]: JsonValue },
  path: string[],
  changes: DiffChange[],
) {
  const { properties: before } = oldSchema;
  const { properties: after, required } = newSchema;
  if (!isRecord(before) || !isRecord(after) || !Array.isArray(required) || isData(path)) return;
  for (const name of required) {
    if (typeof name !== 'string') continue;
    const oldProperty = before[name];
    const newProperty = after[name];
    const wasRequired = Array.isArray(oldSchema.required) && oldSchema.required.includes(name);
    if (
      wasRequired && isRecord(oldProperty) && isRecord(newProperty)
      && oldProperty.default !== undefined && newProperty.default === undefined
    ) {
      changes.push({
        id: `${displayPath([...path, 'properties', name])}:default-removed`,
        category: 'breaking',
        path: displayPath([...path, 'properties', name, 'default']),
        title: `Default removed from required input: ${name}`,
        before: oldProperty.default,
      });
      markSensitive(before, after, name, changes.slice(-1));
    }
  }
}

// MCP hints that clients act on, with the value a missing hint stands for. `safe` is the
// value that lets a client run or retry the tool more freely.
const toolHints = {
  readOnlyHint: { fallback: false, safe: true, claim: 'read-only', lost: 'Tool no longer read-only' },
  destructiveHint: { fallback: true, safe: false, claim: 'non-destructive', lost: 'Tool may now be destructive' },
  idempotentHint: { fallback: false, safe: true, claim: 'idempotent', lost: 'Tool no longer idempotent' },
};

function compareHints(
  oldTool: { [key: string]: JsonValue },
  newTool: { [key: string]: JsonValue },
  path: string[],
  changes: DiffChange[],
) {
  const read = (tool: { [key: string]: JsonValue }, hint: keyof typeof toolHints) => {
    const value = isRecord(tool.annotations) ? tool.annotations[hint] : undefined;
    return typeof value === 'boolean' ? value : toolHints[hint].fallback;
  };
  const wasReadOnly = read(oldTool, 'readOnlyHint');
  const isReadOnly = read(newTool, 'readOnlyHint');

  for (const hint of Object.keys(toolHints) as (keyof typeof toolHints)[]) {
    // The other hints only mean something for a tool that writes, both before and after.
    if (hint !== 'readOnlyHint' && (wasReadOnly || isReadOnly)) continue;
    const before = read(oldTool, hint);
    const after = read(newTool, hint);
    if (before === after) continue;
    const { safe, claim, lost } = toolHints[hint];
    const hintPath = displayPath([...path, 'annotations', hint]);
    // Replaces the plain "value changed" entry for the same key.
    const plain = changes.findIndex((change) => change.path === hintPath);
    if (plain >= 0) changes.splice(plain, 1);
    changes.push({
      id: `${hintPath}:hint`,
      category: after === safe ? 'additive' : 'breaking',
      path: hintPath,
      title: after === safe ? `Tool now claims to be ${claim}` : lost,
      before,
      after,
    });
  }
}

// Clients check a result against the output schema they already hold. If that one allows no
// extra fields, they reject a result that has a new field.
function rejectsNewFields(schema: { [key: string]: JsonValue }) {
  return schema.additionalProperties === false && schema.patternProperties === undefined;
}

function compareValue(
  oldValue: JsonValue | undefined,
  newValue: JsonValue | undefined,
  path: string[],
  changes: DiffChange[],
  oldPropertyNames?: Set<string>,
  candidateRequiredProperties?: Set<string>,
  newProperties?: { [key: string]: JsonValue },
  oldRejectsNewFields = false,
) {
  if (stableString(oldValue) === stableString(newValue)) return;
  const key = path[path.length - 1];
  const parentIsProperties = path[path.length - 1] === 'properties';

  // A property or tool can itself be named "description" or "type". Its value is then an object.
  const isNamedSchema = isRecord(oldValue) || isRecord(newValue);

  if (key === 'description' && !isNamedSchema) {
    changes.push({
      id: `${displayPath(path)}:description`,
      category: 'metadata',
      path: displayPath(path),
      title: 'Description changed',
      before: oldValue,
      after: newValue,
    });
    return;
  }

  if (key === 'type' && !isNamedSchema && oldValue !== undefined && newValue !== undefined) {
    const oldTypes = new Set(Array.isArray(oldValue) ? oldValue : [oldValue]);
    const newTypes = new Set(Array.isArray(newValue) ? newValue : [newValue]);
    const narrowed = [...oldTypes].some((type) => !allowsType(newTypes, type));
    const expanded = [...newTypes].some((type) => !allowsType(oldTypes, type));
    if (narrowed || expanded) {
      const isOutput = isOutputPath(path);
      const breaking = isOutput ? expanded : narrowed;
      const direction = breaking !== isOutput ? 'narrowed' : 'expanded';
      changes.push({
        id: `${displayPath(path)}:type`,
        category: breaking ? 'breaking' : 'additive',
        path: displayPath(path),
        title: `${isOutput ? 'Output' : 'Accepted'} type ${direction}`,
        before: oldValue,
        after: newValue,
      });
      return;
    }
  }

  if (Array.isArray(oldValue) && Array.isArray(newValue)) {
    compareArray(oldValue, newValue, path, changes, oldPropertyNames, newProperties);
    return;
  }

  if (isRecord(oldValue) && isRecord(newValue)) {
    if (!parentIsProperties && !isData(path)) {
      [oldValue, newValue] = compareUnions(oldValue, newValue, path, changes);
    }
    const keys = new Set([...Object.keys(oldValue), ...Object.keys(newValue)]);
    const oldSchemaPropertyNames = isRecord(oldValue.properties)
      ? new Set(Object.keys(oldValue.properties))
      : new Set<string>();
    const newSchemaProperties = isRecord(newValue.properties) ? newValue.properties : {};
    // Providers require "additionalProperties": false in every response schema, so there it does
    // not show that the code reading the answer refuses new fields.
    const rejectsNew = !isResponsePath(path) && rejectsNewFields(oldValue);
    if (!parentIsProperties && !isOutputPath(path)) {
      compareDefaults(oldValue, newValue, path, changes);
    }
    const requiredProperties = candidateRequiredProperties
      ?? (Array.isArray(newValue.required)
        ? new Set(newValue.required.filter((item): item is string => typeof item === 'string'))
        : new Set<string>());
    for (const property of keys) {
      const reported = changes.length;
      const hasOld = Object.prototype.hasOwnProperty.call(oldValue, property);
      const hasNew = Object.prototype.hasOwnProperty.call(newValue, property);
      const propertyPath = [...path, property];
      const emptyValue = !parentIsProperties && hasOld !== hasNew
        ? emptyKeywordValue(property, hasOld ? oldValue[property] : newValue[property])
        : undefined;
      const restriction = parentIsProperties
        ? undefined
        : restrictionChange(property, newValue, oldValue[property], newValue[property], propertyPath);
      if (restriction) {
        changes.push({
          id: `${displayPath(propertyPath)}:restriction`,
          path: displayPath(propertyPath),
          ...restriction,
          ...(hasOld ? { before: oldValue[property] } : {}),
          ...(hasNew ? { after: newValue[property] } : {}),
        });
      } else if (emptyValue !== undefined) {
        compareValue(
          hasOld ? oldValue[property] : emptyValue,
          hasNew ? newValue[property] : emptyValue,
          propertyPath,
          changes,
          property === 'required' ? oldSchemaPropertyNames : undefined,
          property === 'properties' ? requiredProperties : undefined,
          property === 'required' ? newSchemaProperties : undefined,
          property === 'properties' && rejectsNew,
        );
      } else if (!hasNew) {
        const isInputSchema = inputSchemaKeys.includes(property) && typeof oldValue.name === 'string';
        changes.push({
          id: `${displayPath(propertyPath)}:removed`,
          category: parentIsProperties || property === 'outputSchema' || isInputSchema ? 'breaking' : 'metadata',
          path: displayPath(propertyPath),
          title: parentIsProperties
            ? `Property removed: ${property}`
            : property === 'outputSchema' ? 'Output schema removed'
              : isInputSchema ? 'Input schema removed' : `Key removed: ${property}`,
          before: oldValue[property],
        });
      } else if (!hasOld) {
        const isOutput = isOutputPath(propertyPath);
        const isRequiredProperty = !isOutput && parentIsProperties && requiredProperties.has(property);
        const added = newValue[property];
        const hasDefault = isRecord(added) && added.default !== undefined;
        const isRejected = isOutput && parentIsProperties && oldRejectsNewFields;
        changes.push({
          id: `${displayPath(propertyPath)}:added`,
          category: isRejected || (isRequiredProperty && !hasDefault) ? 'breaking' : parentIsProperties ? 'additive' : 'metadata',
          path: displayPath(propertyPath),
          title: isRequiredProperty
            ? `Required property added${hasDefault ? ' with default' : ''}: ${property}`
            : parentIsProperties
              ? `${isOutput ? 'Output' : 'Optional'} property added${isRejected ? ' where extras were not allowed' : ''}: ${property}`
              : `Key added: ${property}`,
          after: newValue[property],
        });
      } else {
        compareValue(
          oldValue[property],
          newValue[property],
          propertyPath,
          changes,
          property === 'required' ? oldSchemaPropertyNames : undefined,
          property === 'properties' ? requiredProperties : undefined,
          property === 'required' ? newSchemaProperties : undefined,
          property === 'properties' && rejectsNew,
        );
      }
      markSensitive(oldValue, newValue, property, changes.slice(reported));
    }
    const isTool = typeof newValue.name === 'string' && toolKeys.some((toolKey) => Object.hasOwn(newValue as object, toolKey));
    if (isTool && !parentIsProperties && !isData(path)) compareHints(oldValue, newValue, path, changes);
    return;
  }

  changes.push({
    id: `${displayPath(path)}:changed`,
    category: 'metadata',
    path: displayPath(path),
    title: 'Value changed',
    before: oldValue,
    after: newValue,
  });
}

function compareResponses({ before, after }: ResponsePair, changes: DiffChange[]) {
  if (before.rest && after.rest) compareValue(expandRefs(before.rest), expandRefs(after.rest), [], changes);
  if (!before.schema || !after.schema) {
    const isAdded = after.schema !== undefined;
    changes.push({
      id: `${responseRoot}:${isAdded ? 'added' : 'removed'}`,
      category: isAdded ? 'additive' : 'breaking',
      path: responseRoot,
      title: isAdded ? 'Response schema added' : 'Response schema removed',
      ...(before.schema ? { before: before.schema } : {}),
      ...(after.schema ? { after: after.schema } : {}),
    });
    return;
  }
  compareValue(expandSchema(before.schema), expandSchema(after.schema), [responseRoot], changes);
  // A plain schema has no notes, which does not mean that they were removed.
  if (before.notes && after.notes && Object.keys(before.notes).length && Object.keys(after.notes).length) {
    compareValue(before.notes, after.notes, ['responseFormat'], changes);
  }
  if (before.strict !== undefined && after.strict !== undefined && before.strict !== after.strict) {
    changes.push({
      id: 'responseFormat.strict',
      category: after.strict ? 'additive' : 'breaking',
      path: 'responseFormat.strict',
      title: after.strict ? 'Schema now enforced' : 'Schema no longer enforced',
      before: before.strict,
      after: after.strict,
    });
  }
}

export function diffJson(oldValue: JsonValue, newValue: JsonValue, options: DiffOptions = {}): DiffChange[] {
  const changes: DiffChange[] = [];
  const responses = findResponseSchemas(oldValue, newValue, options.responseSchema);
  if (responses) compareResponses(responses, changes);
  else compareValue(expandRefs(oldValue), expandRefs(newValue), [], changes);
  const rejected = findRejectedSchemas(oldValue, newValue, options.mcpVersion);
  // These replace the plain change to the same `type`.
  const paths = new Set(rejected.map(({ path }) => path));
  return [...changes.filter(({ path }) => !paths.has(path)), ...rejected];
}

export function estimateTokens(value: JsonValue): number {
  const serialized = JSON.stringify(value);
  return Math.ceil(serialized.length / 4);
}

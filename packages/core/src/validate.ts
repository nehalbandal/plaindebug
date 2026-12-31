import { canonical, findAnchor, resolvePointer } from './analysis.ts';
import type { ExampleFit, ExampleProblem, JsonValue } from './types.ts';

// Checks one value against a JSON Schema. Written here because the common libraries build code
// from the schema, which our security headers forbid. A problem is reported only when it is
// certain: anything that depends on a keyword we do not know is listed in `unchecked` instead.

type Schema = { [key: string]: JsonValue };

const isRecord = (value: JsonValue | undefined): value is Schema =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const has = (record: Schema, key: string) => Object.hasOwn(record, key);

// By the kind of value they apply to.
const uncheckedKeywords: Record<string, string[]> = {
  string: ['format'],
  array: ['contains', 'unevaluatedItems'],
  object: ['dependencies', 'dependentSchemas', 'unevaluatedProperties'],
};

const typeOf = (value: JsonValue) => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;

const knownTypes: JsonValue[] = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null'];

const isOfType = (value: JsonValue, type: JsonValue) => type === 'integer'
  ? typeof value === 'number' && Number.isInteger(value)
  : typeOf(value) === type;

function shorten(value: JsonValue): string {
  const text = JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

function toPattern(source: string): RegExp | undefined {
  for (const flags of ['u', '']) {
    try {
      return new RegExp(source, flags);
    } catch {
      // Not every language writes patterns the way JavaScript does.
    }
  }
  return undefined;
}

const childPath = (path: string, name: string) => path ? `${path}.${name}` : name;

function findTarget(root: JsonValue, ref: string): JsonValue | undefined {
  const pointer = ref === '#' || ref.startsWith('#/') ? ref
    : ref.startsWith('#') ? findAnchor(root, ref) : undefined;
  if (!pointer) return undefined;
  const target = resolvePointer(root, pointer);
  if (target !== undefined) return target;
  try {
    return resolvePointer(root, decodeURIComponent(pointer));
  } catch {
    return undefined;
  }
}

interface Context {
  root: JsonValue;
  acceptDefaults: boolean;
  unchecked: Set<string>;
  /** Counts what was left unchecked, to know whether part of a schema was checked in full. */
  skips: number;
}

/** `mismatch` marks a wrong type or a wrong fixed value, such as `kind: "circle"`. */
type Problem = ExampleProblem & { mismatch?: 'type' | 'value' };

function skip(context: Context, keyword: string) {
  context.unchecked.add(keyword);
  context.skips += 1;
}

function checkLimits(schema: Schema, value: JsonValue, add: (message: string) => void) {
  const limit = (keyword: string) => {
    const number = schema[keyword];
    return typeof number === 'number' ? number : undefined;
  };
  const range = (size: number, minKey: string, maxKey: string, unit: string) => {
    const min = limit(minKey);
    const max = limit(maxKey);
    if (min !== undefined && size < min) add(`has ${size} ${unit}, but needs at least ${min}`);
    if (max !== undefined && size > max) add(`has ${size} ${unit}, but may have at most ${max}`);
  };
  if (typeof value === 'number') {
    const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf } = schema;
    // In old schemas the exclusive keywords are true or false, and change the plain limit.
    if (typeof minimum === 'number' && (exclusiveMinimum === true ? value <= minimum : value < minimum)) {
      add(`is ${value}, but must be ${exclusiveMinimum === true ? 'more than' : 'at least'} ${minimum}`);
    }
    if (typeof maximum === 'number' && (exclusiveMaximum === true ? value >= maximum : value > maximum)) {
      add(`is ${value}, but must be ${exclusiveMaximum === true ? 'less than' : 'at most'} ${maximum}`);
    }
    if (typeof exclusiveMinimum === 'number' && value <= exclusiveMinimum) {
      add(`is ${value}, but must be more than ${exclusiveMinimum}`);
    }
    if (typeof exclusiveMaximum === 'number' && value >= exclusiveMaximum) {
      add(`is ${value}, but must be less than ${exclusiveMaximum}`);
    }
    if (typeof multipleOf === 'number' && multipleOf > 0) {
      const ratio = value / multipleOf;
      // Computers cannot store 0.1 exactly, so allow for a rounding error.
      if (Math.abs(ratio - Math.round(ratio)) > 1e-9 * Math.max(1, Math.abs(ratio))) {
        add(`is ${value}, but must be a multiple of ${multipleOf}`);
      }
    }
  }
  if (typeof value === 'string') range([...value].length, 'minLength', 'maxLength', 'characters');
  if (Array.isArray(value)) {
    range(value.length, 'minItems', 'maxItems', 'items');
    if (schema.uniqueItems === true && new Set(value.map(canonical)).size < value.length) {
      add('has the same item twice, which is not allowed');
    }
  }
  if (isRecord(value)) range(Object.keys(value).length, 'minProperties', 'maxProperties', 'fields');
}

/** The schemas that apply to one field, and whether anything names or allows it. */
function fieldSchemas(schema: Schema, name: string, context?: Context): JsonValue[] {
  const found: JsonValue[] = [];
  if (isRecord(schema.properties) && has(schema.properties, name)) found.push(schema.properties[name]);
  if (isRecord(schema.patternProperties)) {
    for (const [source, child] of Object.entries(schema.patternProperties)) {
      const pattern = toPattern(source);
      if (!pattern) {
        if (context) skip(context, 'patternProperties');
        // It may be allowed by the pattern, so do not call it unknown.
        found.push(true);
      } else if (pattern.test(name)) {
        found.push(child);
      }
    }
  }
  return found;
}

function checkObject(schema: Schema, value: Schema, path: string, context: Context, problems: Problem[]) {
  const properties = isRecord(schema.properties) ? schema.properties : {};
  if (Array.isArray(schema.required)) {
    for (const name of schema.required) {
      if (typeof name !== 'string' || has(value, name)) continue;
      const property = has(properties, name) ? properties[name] : undefined;
      if (context.acceptDefaults && isRecord(property) && property.default !== undefined) continue;
      problems.push({ path: childPath(path, name), message: 'is required, but missing here' });
    }
  }
  if (isRecord(schema.dependentRequired)) {
    for (const [name, needed] of Object.entries(schema.dependentRequired)) {
      if (!has(value, name) || !Array.isArray(needed)) continue;
      for (const other of needed) {
        if (typeof other === 'string' && !has(value, other)) {
          problems.push({ path: childPath(path, other), message: `is required together with ${name}, but missing here` });
        }
      }
    }
  }
  for (const [name, child] of Object.entries(value)) {
    const fieldPath = childPath(path, name);
    if (schema.propertyNames !== undefined && check(schema.propertyNames, name, fieldPath, context).length) {
      problems.push({ path: fieldPath, message: 'has a name that is not allowed' });
    }
    const schemas = fieldSchemas(schema, name, context);
    if (!schemas.length && schema.additionalProperties === false) {
      problems.push({ path: fieldPath, message: 'is not allowed' });
    } else if (!schemas.length && schema.additionalProperties !== undefined) {
      schemas.push(schema.additionalProperties);
    }
    for (const part of schemas) problems.push(...check(part, child, fieldPath, context));
  }
}

// `prefixItems`, or a list in `items` in older schemas, describes the first items one by one.
function itemSchema(schema: Schema, index: number): JsonValue | undefined {
  const first = Array.isArray(schema.prefixItems) ? schema.prefixItems
    : Array.isArray(schema.items) ? schema.items : [];
  if (index < first.length) return first[index];
  return Array.isArray(schema.items) ? schema.additionalItems : schema.items;
}

function checkUnion(
  options: JsonValue[],
  isExclusive: boolean,
  value: JsonValue,
  path: string,
  context: Context,
  seen: string[],
): Problem[] {
  const skipped = context.skips;
  const results = options.map((option) => check(option, value, path, context, seen));
  const matches = results.filter((problems) => !problems.length).length;
  if (matches > 1 && isExclusive && context.skips === skipped) {
    return [{ path, message: `fits ${matches} of the options, but must fit only one` }];
  }
  if (matches) return [];
  // Explain the one option that was clearly meant, such as the object in "object or null".
  const isOther = (problem: Problem) => problem.mismatch !== undefined && (problem.path === path
    // A fixed value in a direct field says which option this is.
    || (problem.mismatch === 'value' && isRecord(value)
      && Object.keys(value).some((name) => problem.path === childPath(path, name))));
  const meant = results.filter((problems) => !problems.some(isOther));
  if (meant.length === 1) return meant[0];
  // Another option can still be meant by the union around this one.
  return [{
    path,
    message: `fits none of the ${options.length} allowed options`,
    ...(meant.length ? {} : { mismatch: 'type' as const }),
  }];
}

/** `seen` holds the references followed for this same value, to stop at a loop. */
function check(schema: JsonValue, value: JsonValue, path: string, context: Context, seen: string[] = []): Problem[] {
  if (schema === false) return [{ path, message: 'is not allowed' }];
  if (!isRecord(schema)) return [];
  const problems: Problem[] = [];
  const add = (message: string, mismatch?: Problem['mismatch']) =>
    problems.push({ path, message, ...(mismatch ? { mismatch } : {}) });
  const same = (part: JsonValue) => check(part, value, path, context, seen);

  if (typeof schema.$ref === 'string') {
    const ref = schema.$ref;
    const target = findTarget(context.root, ref);
    if (target === undefined || seen.includes(ref)) skip(context, '$ref');
    else problems.push(...check(target, value, path, context, [...seen, ref]));
  }
  for (const keyword of ['$dynamicRef', '$recursiveRef']) if (has(schema, keyword)) skip(context, keyword);

  const { type } = schema;
  const types = Array.isArray(type) ? type : type === undefined ? [] : [type];
  if (types.some((item) => !knownTypes.includes(item))) {
    skip(context, 'type');
  } else if (types.length && !types.some((item) => isOfType(value, item))) {
    add(`is ${typeOf(value) === 'number' ? `the number ${String(value)}` : typeOf(value)}, but must be ${types.join(' or ')}`, 'type');
    // Nothing else in the schema can say more about a value of the wrong type.
    return problems;
  }
  if (has(schema, 'const') && canonical(schema.const) !== canonical(value)) {
    add(`is ${shorten(value)}, but must be ${shorten(schema.const)}`, 'value');
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => canonical(item) === canonical(value))) {
    const shown = schema.enum.slice(0, 12).map(shorten).join(', ');
    add(`is ${shorten(value)}, but must be one of ${shown}${schema.enum.length > 12 ? ', ...' : ''}`,
      schema.enum.length === 1 ? 'value' : undefined);
  }
  checkLimits(schema, value, add);
  if (typeof value === 'string' && typeof schema.pattern === 'string') {
    const pattern = toPattern(schema.pattern);
    if (!pattern) skip(context, 'pattern');
    else if (!pattern.test(value)) add(`does not match the pattern ${shorten(schema.pattern)}`);
  }
  for (const keyword of uncheckedKeywords[typeOf(value)] ?? []) if (has(schema, keyword)) skip(context, keyword);

  if (isRecord(value)) checkObject(schema, value, path, context, problems);
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      const part = itemSchema(schema, index);
      if (part !== undefined) problems.push(...check(part, item, `${path}[${index}]`, context));
    });
  }

  if (Array.isArray(schema.allOf)) problems.push(...schema.allOf.flatMap(same));
  if (Array.isArray(schema.anyOf)) problems.push(...checkUnion(schema.anyOf, false, value, path, context, seen));
  if (Array.isArray(schema.oneOf)) problems.push(...checkUnion(schema.oneOf, true, value, path, context, seen));
  if (schema.not !== undefined) {
    const skipped = context.skips;
    if (!same(schema.not).length && context.skips === skipped) add('is excluded by a "not" rule');
  }
  if (schema.if !== undefined) {
    const skipped = context.skips;
    const branch = same(schema.if).length ? schema.else : schema.then;
    if (branch !== undefined && context.skips === skipped) problems.push(...same(branch));
  }
  return problems;
}

/** Every schema that can apply to the same value. `certain` leaves out the ones that may not. */
function flatten(schema: JsonValue, root: JsonValue, certain = false, seen: string[] = []): Schema[] {
  if (!isRecord(schema)) return [];
  const parts: JsonValue[] = [];
  let followed = seen;
  if (typeof schema.$ref === 'string' && !seen.includes(schema.$ref)) {
    followed = [...seen, schema.$ref];
    parts.push(findTarget(root, schema.$ref) ?? null);
  }
  for (const key of certain ? ['allOf'] : ['allOf', 'anyOf', 'oneOf']) {
    const list = schema[key];
    if (Array.isArray(list)) parts.push(...list);
  }
  if (!certain) parts.push(schema.if ?? null, schema.then ?? null, schema.else ?? null);
  return [schema, ...parts.flatMap((part) => flatten(part, root, certain, followed))];
}

// Looks at all schemas for a value together, because one may describe what another leaves open.
function findNotes(
  schemas: JsonValue[],
  value: JsonValue,
  path: string,
  root: JsonValue,
  notes: Pick<ExampleFit, 'ignored' | 'defaulted'>,
) {
  if (value === null || typeof value !== 'object') return;
  const all = schemas.flatMap((schema) => flatten(schema, root));
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      const parts = all.map((schema) => itemSchema(schema, index)).filter((part) => part !== undefined);
      findNotes(parts, item, `${path}[${index}]`, root, notes);
    });
    return;
  }
  for (const schema of schemas.flatMap((part) => flatten(part, root, true))) {
    const { properties, required } = schema;
    if (!isRecord(properties) || !Array.isArray(required)) continue;
    for (const name of required) {
      if (typeof name !== 'string' || has(value, name) || !has(properties, name)) continue;
      const property = properties[name];
      const fieldPath = childPath(path, name);
      if (isRecord(property) && property.default !== undefined && !notes.defaulted.includes(fieldPath)) {
        notes.defaulted.push(fieldPath);
      }
    }
  }
  // A schema without any names, such as a free-form map, ignores nothing.
  const names = all.some((schema) => isRecord(schema.properties) && Object.keys(schema.properties).length);
  // With these we cannot tell, or the field was already reported as a problem.
  const isUnsure = all.some((schema) => schema.additionalProperties === false
    || uncheckedKeywords.object.some((keyword) => has(schema, keyword))
    || (typeof schema.$ref === 'string' && findTarget(root, schema.$ref) === undefined));
  for (const [name, child] of Object.entries(value)) {
    const parts = all.flatMap((schema) => {
      const found = fieldSchemas(schema, name);
      return !found.length && isRecord(schema.additionalProperties) && Object.keys(schema.additionalProperties).length
        ? [schema.additionalProperties] : found;
    });
    if (parts.length) findNotes(parts, child, childPath(path, name), root, notes);
    else if (names && !isUnsure) notes.ignored.push(childPath(path, name));
  }
}

/** With `acceptDefaults`, a missing required field that has a default is not a problem. */
export function checkValue(schema: JsonValue, value: JsonValue, acceptDefaults = false): ExampleFit {
  const context: Context = { root: schema, acceptDefaults, unchecked: new Set(), skips: 0 };
  const found = check(schema, value, '', context);
  const unique = new Map(found.map(({ path, message }) => [`${path}\n${message}`, { path, message }]));
  const notes: Pick<ExampleFit, 'ignored' | 'defaulted'> = { ignored: [], defaulted: [] };
  findNotes([schema], value, '', schema, notes);
  return {
    problems: [...unique.values()],
    ignored: notes.ignored,
    defaulted: acceptDefaults ? notes.defaulted : [],
    unchecked: [...context.unchecked].sort(),
  };
}

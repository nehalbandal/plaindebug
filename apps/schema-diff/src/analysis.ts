export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type ChangeCategory = 'breaking' | 'additive' | 'metadata';

export type DiffChange = {
  id: string;
  category: ChangeCategory;
  path: string;
  title: string;
  before?: JsonValue;
  after?: JsonValue;
};

export type GrowthContributor = {
  path: string;
  tokens: number;
};

const isRecord = (value: JsonValue | undefined): value is {
  [key: string]: JsonValue;
} => value !== null && typeof value === 'object' && !Array.isArray(value);

const displayPath = (parts: string[]) => parts.length ? parts.join('.') : '$';
const stableString = (value: JsonValue | undefined) => JSON.stringify(value);

function isToolArray(path: string[], oldValue: JsonValue[], newValue: JsonValue[]) {
  return path[path.length - 1] === 'tools'
    && [...oldValue, ...newValue].every(isTool);
}

function isTool(value: JsonValue): value is { [key: string]: JsonValue } & { name: string } {
  return isRecord(value) && typeof value.name === 'string';
}

function compareArray(
  oldValue: JsonValue[],
  newValue: JsonValue[],
  path: string[],
  changes: DiffChange[],
  oldPropertyNames?: Set<string>,
) {
  const key = path[path.length - 1];
  if (key === 'required' || key === 'enum') {
    const oldItems = new Set(oldValue.map(stableString));
    const newItems = new Set(newValue.map(stableString));
    for (const item of oldValue) {
      if (!newItems.has(stableString(item))) {
        changes.push({
          id: `${displayPath(path)}:removed:${stableString(item)}`,
          category: key === 'required' ? 'additive' : 'breaking',
          path: displayPath(path),
          title: key === 'required'
            ? `No longer required: ${String(item)}`
            : `Enum value removed: ${String(item)}`,
          before: item,
        });
      }
    }
    for (const item of newValue) {
      if (!oldItems.has(stableString(item))) {
        if (
          key === 'required'
          && oldPropertyNames
          && !oldPropertyNames.has(String(item))
        ) continue;
        changes.push({
          id: `${displayPath(path)}:added:${stableString(item)}`,
          category: key === 'required' ? 'breaking' : 'additive',
          path: displayPath(path),
          title: key === 'required'
            ? `Newly required: ${String(item)}`
            : `Enum value added: ${String(item)}`,
          after: item,
        });
      }
    }
    return;
  }

  if (isToolArray(path, oldValue, newValue)) {
    const oldTools = new Map(oldValue.filter(isTool).map((tool) => [tool.name, tool]));
    const newTools = new Map(newValue.filter(isTool).map((tool) => [tool.name, tool]));
    for (const [name, tool] of oldTools) {
      const newTool = newTools.get(name);
      if (newTool === undefined) {
        changes.push({
          id: `${displayPath(path)}:${name}:removed`,
          category: 'breaking',
          path: `${displayPath(path)}.${name}`,
          title: `Tool removed: ${name}`,
          before: tool,
        });
      } else {
        compareValue(tool, newTool, [...path, name], changes);
      }
    }
    for (const [name, tool] of newTools) {
      if (!oldTools.has(name)) {
        changes.push({
          id: `${displayPath(path)}:${name}:added`,
          category: 'additive',
          path: `${displayPath(path)}.${name}`,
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

function compareValue(
  oldValue: JsonValue | undefined,
  newValue: JsonValue | undefined,
  path: string[],
  changes: DiffChange[],
  oldPropertyNames?: Set<string>,
  candidateRequiredProperties?: Set<string>,
) {
  if (stableString(oldValue) === stableString(newValue)) return;
  const key = path[path.length - 1];
  const parentIsProperties = path[path.length - 1] === 'properties';

  if (key === 'description') {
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

  if (key === 'type' && oldValue !== undefined && newValue !== undefined) {
    const oldTypes = new Set(Array.isArray(oldValue) ? oldValue : [oldValue]);
    const newTypes = new Set(Array.isArray(newValue) ? newValue : [newValue]);
    const narrowed = [...oldTypes].some((type) => !newTypes.has(type));
    const expanded = [...newTypes].some((type) => !oldTypes.has(type));
    if (narrowed || expanded) {
      changes.push({
        id: `${displayPath(path)}:type`,
        category: narrowed ? 'breaking' : 'additive',
        path: displayPath(path),
        title: narrowed ? 'Accepted type narrowed' : 'Accepted type expanded',
        before: oldValue,
        after: newValue,
      });
      return;
    }
  }

  if (Array.isArray(oldValue) && Array.isArray(newValue)) {
    compareArray(oldValue, newValue, path, changes, oldPropertyNames);
    return;
  }

  if (isRecord(oldValue) && isRecord(newValue)) {
    const keys = new Set([...Object.keys(oldValue), ...Object.keys(newValue)]);
    const oldSchemaPropertyNames = isRecord(oldValue.properties)
      ? new Set(Object.keys(oldValue.properties))
      : new Set<string>();
    const requiredProperties = candidateRequiredProperties
      ?? (Array.isArray(newValue.required)
        ? new Set(newValue.required.filter((item): item is string => typeof item === 'string'))
        : new Set<string>());
    for (const property of keys) {
      const hasOld = Object.prototype.hasOwnProperty.call(oldValue, property);
      const hasNew = Object.prototype.hasOwnProperty.call(newValue, property);
      const propertyPath = [...path, property];
      if (!hasNew) {
        changes.push({
          id: `${displayPath(propertyPath)}:removed`,
          category: parentIsProperties ? 'breaking' : 'metadata',
          path: displayPath(propertyPath),
          title: parentIsProperties ? `Property removed: ${property}` : `Key removed: ${property}`,
          before: oldValue[property],
        });
      } else if (!hasOld) {
        const isRequiredProperty = parentIsProperties && requiredProperties.has(property);
        changes.push({
          id: `${displayPath(propertyPath)}:added`,
          category: isRequiredProperty ? 'breaking' : parentIsProperties ? 'additive' : 'metadata',
          path: displayPath(propertyPath),
          title: isRequiredProperty
            ? `Required property added: ${property}`
            : parentIsProperties
              ? `Optional property added: ${property}`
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
        );
      }
    }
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

export function diffJson(oldValue: JsonValue, newValue: JsonValue): DiffChange[] {
  const changes: DiffChange[] = [];
  compareValue(oldValue, newValue, [], changes);
  return changes;
}

export function estimateTokens(value: JsonValue): number {
  const serialized = JSON.stringify(value);
  return Math.ceil(serialized.length / 4);
}

function collectGrowth(
  oldValue: JsonValue | undefined,
  newValue: JsonValue | undefined,
  path: string[],
  output: GrowthContributor[],
) {
  if (stableString(oldValue) === stableString(newValue)) return;
  if (typeof oldValue === 'string' || typeof newValue === 'string') {
    const oldTokens = typeof oldValue === 'string' ? Math.ceil(oldValue.length / 4) : 0;
    const newTokens = typeof newValue === 'string' ? Math.ceil(newValue.length / 4) : 0;
    if (newTokens > oldTokens) {
      output.push({ path: displayPath(path), tokens: newTokens - oldTokens });
    }
    return;
  }
  if (isRecord(oldValue) && isRecord(newValue)) {
    const keys = new Set([...Object.keys(oldValue), ...Object.keys(newValue)]);
    for (const key of keys) {
      collectGrowth(oldValue[key], newValue[key], [...path, key], output);
    }
    return;
  }
  if (Array.isArray(oldValue) && Array.isArray(newValue)) {
    const count = Math.max(oldValue.length, newValue.length);
    for (let index = 0; index < count; index += 1) {
      collectGrowth(oldValue[index], newValue[index], [...path, `[${index}]`], output);
    }
    return;
  }
  const before = oldValue === undefined ? 0 : estimateTokens(oldValue);
  const after = newValue === undefined ? 0 : estimateTokens(newValue);
  if (after > before) output.push({ path: displayPath(path), tokens: after - before });
}

export function topGrowthContributors(
  oldValue: JsonValue,
  newValue: JsonValue,
): GrowthContributor[] {
  const growth: GrowthContributor[] = [];
  collectGrowth(oldValue, newValue, [], growth);
  return growth.sort((a, b) => b.tokens - a.tokens).slice(0, 3);
}

export type RedactionOptions = { includePii: boolean };
export type RedactionResult = { value: JsonValue; count: number };

const credentialPatterns = [
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
];
const piiPatterns = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi,
  /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g,
];
const sensitiveKeyPattern = /password|passwd|secret|token|authorization|apikey/;

function redactString(value: string, includePii: boolean): RedactionResult {
  let count = 0;
  let output = value;
  const patterns = includePii ? [...credentialPatterns, ...piiPatterns] : credentialPatterns;
  for (const pattern of patterns) {
    output = output.replace(pattern, () => {
      count += 1;
      return '[REDACTED]';
    });
  }
  return { value: output, count };
}

export function redactJson(
  value: JsonValue,
  options: RedactionOptions = { includePii: true },
): RedactionResult {
  if (Array.isArray(value)) {
    let count = 0;
    const redacted = value.map((item) => {
      const result = redactJson(item, options);
      count += result.count;
      return result.value;
    });
    return { value: redacted, count };
  }

  if (isRecord(value)) {
    let count = 0;
    const redacted: { [key: string]: JsonValue } = {};
    for (const [key, child] of Object.entries(value)) {
      if (sensitiveKeyPattern.test(key.replace(/[^a-z]/gi, '').toLowerCase())) {
        redacted[key] = '[REDACTED]';
        count += 1;
      } else {
        const result = redactJson(child, options);
        redacted[key] = result.value;
        count += result.count;
      }
    }
    return { value: redacted, count };
  }

  return typeof value === 'string'
    ? redactString(value, options.includePii)
    : { value, count: 0 };
}

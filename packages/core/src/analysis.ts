import type { DiffChange, JsonValue } from './types.ts';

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

// Inputs break callers when they accept less; outputs break readers when they guarantee less.
function isOutputPath(path: string[]) {
  return path.some((part, index) =>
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

// Keywords whose presence limits what is allowed, so adding or removing one is not just a new key.
function restrictionChange(
  keyword: string,
  before: JsonValue | undefined,
  after: JsonValue | undefined,
  isOutput: boolean,
): Pick<DiffChange, 'category' | 'title'> | undefined {
  if (keyword === 'enum') {
    if (before === undefined) {
      return { category: isOutput ? 'additive' : 'breaking', title: 'Allowed values restricted' };
    }
    if (after === undefined) return { category: 'additive', title: 'Allowed values no longer restricted' };
  }
  if (keyword === 'additionalProperties' && !isOutput) {
    if (after === false && before !== false) {
      return { category: 'breaking', title: 'Extra properties no longer allowed' };
    }
    if (before === false && after !== false) {
      return { category: 'additive', title: 'Extra properties now allowed' };
    }
  }
  return undefined;
}

function compareArray(
  oldValue: JsonValue[],
  newValue: JsonValue[],
  path: string[],
  changes: DiffChange[],
  oldPropertyNames?: Set<string>,
  newPropertyNames?: Set<string>,
) {
  const key = path[path.length - 1];
  const isOutput = isOutputPath(path);
  if (key === 'required' || key === 'enum') {
    const oldItems = new Set(oldValue.map(stableString));
    const newItems = new Set(newValue.map(stableString));
    for (const item of oldValue) {
      if (!newItems.has(stableString(item))) {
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
          && newPropertyNames?.has(String(item))
          && !oldPropertyNames?.has(String(item))
        ) continue;
        changes.push({
          id: `${displayPath(path)}:added:${stableString(item)}`,
          category: key === 'required' && !isOutput ? 'breaking' : 'additive',
          path: displayPath(path),
          title: key === 'required'
            ? `${isOutput ? 'Now guaranteed' : 'Newly required'}: ${String(item)}`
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
  newPropertyNames?: Set<string>,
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
    compareArray(oldValue, newValue, path, changes, oldPropertyNames, newPropertyNames);
    return;
  }

  if (isRecord(oldValue) && isRecord(newValue)) {
    const keys = new Set([...Object.keys(oldValue), ...Object.keys(newValue)]);
    const oldSchemaPropertyNames = isRecord(oldValue.properties)
      ? new Set(Object.keys(oldValue.properties))
      : new Set<string>();
    const newSchemaPropertyNames = isRecord(newValue.properties)
      ? new Set(Object.keys(newValue.properties))
      : new Set<string>();
    const requiredProperties = candidateRequiredProperties
      ?? (Array.isArray(newValue.required)
        ? new Set(newValue.required.filter((item): item is string => typeof item === 'string'))
        : new Set<string>());
    for (const property of keys) {
      const hasOld = Object.prototype.hasOwnProperty.call(oldValue, property);
      const hasNew = Object.prototype.hasOwnProperty.call(newValue, property);
      const propertyPath = [...path, property];
      const emptyValue = !parentIsProperties && hasOld !== hasNew
        ? emptyKeywordValue(property, hasOld ? oldValue[property] : newValue[property])
        : undefined;
      const restriction = parentIsProperties
        ? undefined
        : restrictionChange(property, oldValue[property], newValue[property], isOutputPath(propertyPath));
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
          property === 'required' ? newSchemaPropertyNames : undefined,
        );
      } else if (!hasNew) {
        changes.push({
          id: `${displayPath(propertyPath)}:removed`,
          category: parentIsProperties || property === 'outputSchema' ? 'breaking' : 'metadata',
          path: displayPath(propertyPath),
          title: parentIsProperties
            ? `Property removed: ${property}`
            : property === 'outputSchema' ? 'Output schema removed' : `Key removed: ${property}`,
          before: oldValue[property],
        });
      } else if (!hasOld) {
        const isOutput = isOutputPath(propertyPath);
        const isRequiredProperty = !isOutput && parentIsProperties && requiredProperties.has(property);
        changes.push({
          id: `${displayPath(propertyPath)}:added`,
          category: isRequiredProperty ? 'breaking' : parentIsProperties ? 'additive' : 'metadata',
          path: displayPath(propertyPath),
          title: isRequiredProperty
            ? `Required property added: ${property}`
            : parentIsProperties
              ? `${isOutput ? 'Output' : 'Optional'} property added: ${property}`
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
          property === 'required' ? newSchemaPropertyNames : undefined,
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

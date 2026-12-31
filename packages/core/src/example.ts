import { definition, inputSchema } from './providers.ts';
import { findResponseSchemas, findSchemaRole } from './responseSchema.ts';
import { findToolList } from './toolList.ts';
import type { ExampleCheck, ExampleOptions, JsonValue } from './types.ts';
import { checkValue } from './validate.ts';

// Finds the real tool call or answer inside what people save from logs, and checks it against
// both versions of its schema.

type JsonObject = { [key: string]: JsonValue };

const isRecord = (value: JsonValue | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

interface Call {
  name: string;
  /** Missing when the text was not JSON. */
  input?: JsonValue;
}

interface Found {
  calls: Call[];
  texts: string[];
}

function parse(text: string): JsonValue | undefined {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return undefined;
  }
}

// OpenAI sends the arguments as JSON inside a text.
const toInput = (value: JsonValue | undefined) => typeof value === 'string' ? parse(value) : value;

function readCall(value: JsonValue | undefined): Call | undefined {
  if (!isRecord(value)) return undefined;
  if (value.method === 'tools/call' && isRecord(value.params) && typeof value.params.name === 'string') {
    // MCP lets a call without arguments leave them out.
    return { name: value.params.name, input: value.params.arguments ?? {} };
  }
  const source = isRecord(value.function) ? value.function : value;
  if (typeof source.name !== 'string') return undefined;
  if (value.type === 'tool_use' || value.type === 'mcp_tool_use') return { name: source.name, input: source.input };
  const isCall = value.type === 'function_call' || isRecord(value.function)
    // Only what a call needs, so that ordinary data with a name is not taken for one.
    || Object.keys(value).every((key) => ['name', 'arguments', '_meta'].includes(key));
  if (!isCall || (typeof source.arguments !== 'string' && !isRecord(source.arguments))) return undefined;
  return { name: source.name, input: toInput(source.arguments) };
}

function readBlocks(blocks: JsonValue | undefined): Found {
  const found: Found = { calls: [], texts: [] };
  if (typeof blocks === 'string') found.texts.push(blocks);
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const call = readCall(block);
    if (call) found.calls.push(call);
    else if (isRecord(block) && typeof block.text === 'string') found.texts.push(block.text);
    else if (isRecord(block) && block.type === 'message') found.texts.push(...readBlocks(block.content).texts);
  }
  return found;
}

/** Returns undefined for JSON that is not a call or a provider's reply. */
function readReply(value: JsonValue): Found | undefined {
  const call = readCall(value);
  if (call) return { calls: [call], texts: [] };
  if (Array.isArray(value)) {
    const found = readBlocks(value);
    return found.calls.length ? found : undefined;
  }
  if (!isRecord(value)) return undefined;
  if (value.object === 'response') return readBlocks(value.output);
  const choice = Array.isArray(value.choices) ? value.choices[0] : undefined;
  const message = isRecord(choice) && isRecord(choice.message) ? choice.message : value;
  if (message.role !== 'assistant') return undefined;
  const content = readBlocks(message.content);
  return { calls: [...readBlocks(message.tool_calls).calls, ...content.calls], texts: content.texts };
}

const isToolResult = (value: JsonValue): boolean => isRecord(value)
  && (value.type === 'tool_result' || value.role === 'tool' || value.type === 'function_call_output'
    || (Array.isArray(value.content) && (value.structuredContent !== undefined || typeof value.isError === 'boolean'))
    || (value.jsonrpc !== undefined && isRecord(value.result)));

function readTools(document: JsonValue): Map<string, JsonValue> {
  const list = findToolList(document)?.tools ?? [document];
  const tools = new Map<string, JsonValue>();
  for (const tool of list) {
    if (!isRecord(tool)) continue;
    const { name } = definition(tool);
    const schema = inputSchema(tool);
    if (typeof name === 'string' && schema && !tools.has(name)) tools.set(name, schema);
  }
  return tools;
}

const cannotCheck = (reason: string): ExampleCheck => ({ status: 'cannot-check', reason });

/**
 * Checks one real tool call, or one real answer, against both versions of its schema.
 *
 * An old answer that fits both versions does not prove that the change is safe: the new schema
 * may also allow answers that the old code cannot read. `diffJson` finds those.
 */
export function checkExample(
  baseline: JsonValue,
  candidate: JsonValue,
  example: JsonValue,
  options: ExampleOptions = {},
): ExampleCheck {
  const role = findSchemaRole(baseline, candidate);
  const reply = readReply(example);
  const calls = reply?.calls ?? [];
  if (calls.length > 1) return cannotCheck(`This holds ${calls.length} tool calls. Paste one of them.`);
  const [call] = calls;
  if (call && call.input === undefined) return cannotCheck('The arguments of this tool call are not valid JSON.');
  if (!call && isToolResult(example)) {
    return cannotCheck('This is what a tool returned. Only tool calls and AI answers can be tested.');
  }

  const oldTools = readTools(baseline);
  const newTools = readTools(candidate);
  const names = [...new Set([...oldTools.keys(), ...newTools.keys()])];
  const compare = (
    kind: 'call' | 'answer',
    before: JsonValue | undefined,
    after: JsonValue | undefined,
    value: JsonValue,
  ) => ({
    status: 'checked' as const,
    kind,
    ...(before === undefined ? {} : { before: checkValue(before, value, kind === 'call') }),
    ...(after === undefined ? {} : { after: checkValue(after, value, kind === 'call') }),
  });

  if (call && names.length) {
    if (!names.includes(call.name)) return cannotCheck(`Neither tool list has a tool named "${call.name}".`);
    return {
      ...compare('call', oldTools.get(call.name), newTools.get(call.name), call.input as JsonValue),
      tool: call.name,
    };
  }

  const responses = findResponseSchemas(baseline, candidate, options.responseSchema);
  if (responses) {
    if (call) return cannotCheck('This is a tool call, but the files hold a response schema.');
    const answer = reply ? parse(reply.texts.join('')) : example;
    if (answer === undefined) return cannotCheck('The text of this answer is not valid JSON.');
    return compare('answer', responses.before.schema, responses.after.schema, answer);
  }

  if (!call && reply) return cannotCheck('This is an AI\'s answer without a tool call. Paste a tool call instead.');
  const value = call ? call.input as JsonValue : example;
  // The arguments alone do not say which tool they are for.
  if (names.length) {
    const tool = names.length === 1 ? names[0] : names.find((name) => name === options.tool);
    if (tool === undefined) return { status: 'choose-tool', tools: names };
    return { ...compare('call', oldTools.get(tool), newTools.get(tool), value), tool, tools: names };
  }
  if (role === 'unclear') return compare('call', baseline, candidate, value);
  return cannotCheck('The two files hold no tool or response schema that we recognise.');
}

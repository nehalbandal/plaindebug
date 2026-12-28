export interface JsonErrorHint {
  title: string;
  message: string;
  hint: string;
  line?: number;
  column?: number;
}

function findRawControlCharacter(input: string): number | undefined {
  let inString = false;
  let escaped = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (character === '"') {
      inString = !inString;
      continue;
    }
    if (inString && character !== undefined && character.charCodeAt(0) < 0x20) {
      return index;
    }
  }
}

function getLocation(
  rawMessage: string,
  input: string,
  fallbackPosition?: number
): { line?: number; column?: number } {
  const explicitLocation = rawMessage.match(
    /\bline\s+(\d+)\s+column\s+(\d+)\b/i
  );
  if (explicitLocation) {
    return {
      line: Number(explicitLocation[1]),
      column: Number(explicitLocation[2]),
    };
  }

  const positionMatch = rawMessage.match(/\bposition\s+(\d+)\b/i);
  const position =
    positionMatch?.[1] !== undefined
      ? Number(positionMatch[1])
      : fallbackPosition;
  if (position === undefined || !Number.isFinite(position)) return {};

  let line = 1;
  let column = 1;
  const end = Math.min(Math.max(0, position), input.length);
  for (let index = 0; index < end; index += 1) {
    const character = input[index];
    if (character === '\r') {
      line += 1;
      column = 1;
      if (input[index + 1] === '\n') index += 1;
    } else if (character === '\n') {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

function isTrailingCommaAt(
  input: string,
  position: number | undefined
): boolean {
  if (position === undefined) return /,\s*[}\]]/.test(input);
  const start = Math.max(0, position - 8);
  const end = Math.min(input.length, position + 9);
  return /,\s*[}\]]/.test(input.slice(start, end));
}

function isLikelyUnquotedKey(input: string, position: number | undefined): boolean {
  if (position === undefined) return false;
  const before = input.slice(0, position).trimEnd();
  const previous = before[before.length - 1];
  if (previous !== '{' && previous !== ',') return false;
  return /^[\s]*[A-Za-z_$][\w$-]*\s*:/.test(input.slice(position));
}

export function formatJsonErrorHint(
  rawMessage: string,
  input: string
): JsonErrorHint {
  if (
    !/(?:json|syntax|unexpected|expected|control character|unterminated|property name)/i.test(
      rawMessage
    )
  ) {
    return {
      title: 'Analysis error',
      message: rawMessage,
      hint: 'Check the Local Worker status and try again.',
    };
  }

  const positionMatch = rawMessage.match(/\bposition\s+(\d+)\b/i);
  const position =
    positionMatch?.[1] === undefined ? undefined : Number(positionMatch[1]);
  const rawControlPosition =
    findRawControlCharacter(input);
  const isControlCharacterError =
    /bad control character|control character in string/i.test(rawMessage) ||
    rawControlPosition !== undefined;
  const isTrailingCommaError =
    /expected double-quoted property name/i.test(rawMessage) ||
    (/unexpected token/i.test(rawMessage) &&
      isTrailingCommaAt(input, position));
  const isUnquotedKeyError =
    /expected (?:double-quoted )?property name|single.?quoted/i.test(rawMessage) ||
    (position !== undefined &&
      input[position] === "'" &&
      /unexpected token/i.test(rawMessage)) ||
    (/unexpected token/i.test(rawMessage) &&
      isLikelyUnquotedKey(input, position));
  const isTruncatedError =
    /unexpected end|end of json|unterminated string/i.test(rawMessage) ||
    (/unexpected token/i.test(rawMessage) &&
      position !== undefined &&
      position >= input.trimEnd().length);

  let message = 'The payload could not be parsed as valid JSON.';
  let hint =
    'Check the parser detail and make sure the payload follows JSON syntax.';
  if (isControlCharacterError) {
    message = 'JSON strings cannot contain raw line breaks or control characters.';
    hint =
      'Replace literal line breaks inside quoted values (such as `content[].text`) with `\\n`.';
  } else if (isTrailingCommaError) {
    message = 'JSON does not allow a comma after the last item in an object or array.';
    hint = 'Remove trailing commas before `}` or `]`.';
  } else if (isUnquotedKeyError) {
    message = 'JSON object keys and string values must use double quotes.';
    hint = 'Use double quotes (`"`) for all JSON keys and string values.';
  } else if (isTruncatedError) {
    message = 'The JSON appears to end before the payload is complete.';
    hint = 'Check for missing closing braces `}` or brackets `]`.';
  }

  const location = getLocation(
    rawMessage,
    input,
    isControlCharacterError ? rawControlPosition : undefined
  );
  return {
    title: 'Invalid JSON payload',
    message,
    hint,
    ...location,
  };
}

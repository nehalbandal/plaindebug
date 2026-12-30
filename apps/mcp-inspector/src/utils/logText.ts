function parses(text: string) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Whether the text is a log or a JSON Lines file, and not one JSON document with a mistake in it. */
export function isLogText(text: string): boolean {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed || parses(trimmed)) return false;
  const firstLine = trimmed.split('\n', 1)[0].trim();
  if (/^[{[]/.test(firstLine) && parses(firstLine)) return true;
  // "[2026-12-30 12:00]" starts a log line, "[{" and "[" start JSON.
  return !/^(?:[{}\]"]|\[\s*(?:[[{"]|$))/.test(firstLine);
}

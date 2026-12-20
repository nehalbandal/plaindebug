export interface DiffLine {
  type: 'same' | 'removed' | 'added';
  text: string;
}

export function minifyJsonFormattingOnly(rawJson: string): {
  ok: boolean;
  minified: string;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson);
    return { ok: true, minified: JSON.stringify(parsed) };
  } catch (err) {
    return {
      ok: false,
      minified: rawJson,
      error: err instanceof Error ? err.message : 'Invalid JSON',
    };
  }
}

export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const beforeLines = beforeText.split('\n');
  const afterLines = afterText.split('\n');
  const maxLen = Math.max(beforeLines.length, afterLines.length);
  const diff: DiffLine[] = [];

  for (let i = 0; i < maxLen; i += 1) {
    const b = beforeLines[i];
    const a = afterLines[i];
    if (b === a && b !== undefined) {
      diff.push({ type: 'same', text: b });
    } else {
      if (b !== undefined) diff.push({ type: 'removed', text: b });
      if (a !== undefined) diff.push({ type: 'added', text: a });
    }
  }

  return diff;
}

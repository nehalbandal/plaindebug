import type { CleanedText } from '@plaindebug/core';

/** Above this size an editor gets slow, so the text is cleaned without showing it. */
export const maxEditorLength = 1_000_000;
export const maxFileBytes = 50_000_000;

const extensions: Record<CleanedText['format'], string> = { json: 'json', jsonl: 'jsonl', har: 'har', text: 'log' };

export function cleanedFileName(name: string | undefined, format: CleanedText['format']): string {
  if (!name) return `cleaned.${extensions[format]}`;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)}.cleaned${name.slice(dot)}` : `${name}.cleaned`;
}

/** The start of a long text, cut at the end of a line. */
export function previewOf(text: string, limit = 50_000): { text: string; isCut: boolean } {
  if (text.length <= limit) return { text, isCut: false };
  const end = text.lastIndexOf('\n', limit);
  return { text: text.slice(0, end > 0 ? end : limit), isCut: true };
}

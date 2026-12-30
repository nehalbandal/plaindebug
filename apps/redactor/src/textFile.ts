import type { CleanedText } from '@plaindebug/core';

/** Above this size an editor gets slow, so the text is cleaned without showing it. */
export const maxEditorLength = 1_000_000;
export const maxFileBytes = 50_000_000;

/** Reads a text file. PowerShell saves UTF-16, which starts with a mark. */
export function decodeText(bytes: Uint8Array): string | undefined {
  const isUtf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  const encoding = !isUtf16 ? 'utf-8' : bytes[0] === 0xff ? 'utf-16le' : 'utf-16be';
  const text = new TextDecoder(encoding).decode(bytes);
  // Pictures, archives and databases contain this character. Text does not.
  return text.includes('\0') ? undefined : text;
}

const extensions: Record<CleanedText['format'], string> = { json: 'json', jsonl: 'jsonl', text: 'log' };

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

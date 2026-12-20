import { useMemo, useState } from 'react';
import { computeLineDiff, minifyJsonFormattingOnly } from '../utils/jsonDiff';
import type { AnalysisResult } from '../types/payload';

interface MinifierDiffProps {
  rawJson: string;
  onApplyMinified: (minified: string) => void;
  verifiedOuterWhitespaceDelta?: number;
  tokenizerEncoding?: AnalysisResult['encoding'];
}

export function MinifierDiff({
  rawJson,
  onApplyMinified,
  verifiedOuterWhitespaceDelta,
  tokenizerEncoding,
}: MinifierDiffProps) {
  const [copied, setCopied] = useState(false);
  const [showDiff, setShowDiff] = useState(false);

  const minResult = useMemo(() => minifyJsonFormattingOnly(rawJson), [rawJson]);
  const prettyOriginal = useMemo(() => {
    try {
      return JSON.stringify(JSON.parse(rawJson), null, 2);
    } catch {
      return rawJson;
    }
  }, [rawJson]);

  const diffLines = useMemo(
    () => (showDiff && minResult.ok ? computeLineDiff(prettyOriginal, minResult.minified) : []),
    [showDiff, minResult.ok, minResult.minified, prettyOriginal]
  );

  if (!minResult.ok) return null;

  const bytesSaved = new TextEncoder().encode(rawJson).length -
    new TextEncoder().encode(minResult.minified).length;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(minResult.minified);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs uppercase tracking-wider text-slate-400">
            Safe Formatting Minifier (Zero Semantic Changes)
          </h2>
          <p className="text-xs text-slate-500">
            {bytesSaved > 0 ? `${bytesSaved} bytes removable` : 'No outer bytes removable'}
          </p>
          {typeof verifiedOuterWhitespaceDelta === 'number' && (
            <p className="text-xs text-slate-500">
              −{verifiedOuterWhitespaceDelta.toLocaleString()} tok{' '}
              {tokenizerEncoding === 'byte_estimator'
                ? 'estimated by byte estimator'
                : 'measured by active tokenizer'}
              ; outer JSON only. Embedded{' '}
              <code className="text-slate-400">content[].text</code> stays unchanged.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDiff((v) => !v)}
            className="px-2.5 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700"
          >
            {showDiff ? 'Hide Diff' : 'Compare Diff'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="px-2.5 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700"
          >
            {copied ? 'Copied' : 'Copy Minified'}
          </button>
          <button
            type="button"
            onClick={() => onApplyMinified(minResult.minified)}
            className="px-2.5 py-1 text-xs rounded bg-sky-600 hover:bg-sky-500 text-white"
          >
            Apply to Editor
          </button>
        </div>
      </div>

      {showDiff && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-mono max-h-60 overflow-auto bg-slate-950 p-2 rounded border border-slate-800">
          <div className="space-y-0.5">
            <div className="text-rose-400 font-sans text-[10px] uppercase">Before (Formatted)</div>
            {diffLines
              .filter((l) => l.type !== 'added')
              .map((l, idx) => (
                <div
                  key={`b-${idx}`}
                  className={l.type === 'removed' ? 'bg-rose-950/50 text-rose-200 px-1' : 'text-slate-400 px-1'}
                >
                  {l.text}
                </div>
              ))}
          </div>
          <div className="space-y-0.5">
            <div className="text-emerald-400 font-sans text-[10px] uppercase">After (Minified)</div>
            {diffLines
              .filter((l) => l.type !== 'removed')
              .map((l, idx) => (
                <div
                  key={`a-${idx}`}
                  className={l.type === 'added' ? 'bg-emerald-950/50 text-emerald-200 px-1' : 'text-slate-400 px-1'}
                >
                  {l.text}
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

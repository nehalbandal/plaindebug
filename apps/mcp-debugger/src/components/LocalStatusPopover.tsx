import { useEffect, useRef, useState } from 'react';
import type { WorkerInitializationStatus } from '../types/payload';

interface LocalStatusPopoverProps {
  status: WorkerInitializationStatus;
  lastRunDurationMs: number | null;
  lastRunWasFallback: boolean;
}

const statusLabels: Record<WorkerInitializationStatus['status'], string> = {
  initializing: 'Initializing',
  ready: 'Ready',
  fallback: 'Fallback',
  error: 'Error',
};

const statusClasses: Record<WorkerInitializationStatus['status'], string> = {
  initializing: 'border-amber-200 bg-amber-50 text-amber-900',
  ready: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  fallback: 'border-amber-200 bg-amber-50 text-amber-900',
  error: 'border-rose-200 bg-rose-50 text-rose-900',
};

function formatLastInit(lastInitAt: string | null): string {
  if (!lastInitAt) return 'Not completed yet';
  const timestamp = new Date(lastInitAt);
  return Number.isNaN(timestamp.getTime())
    ? lastInitAt
    : timestamp.toLocaleTimeString();
}

export function LocalStatusPopover({
  status,
  lastRunDurationMs,
  lastRunWasFallback,
}: LocalStatusPopoverProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const label = statusLabels[status.status];

  useEffect(() => {
    if (!isOpen) return;

    popoverRef.current?.focus();
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target)
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={isOpen}
        aria-controls="local-processing-popover"
        aria-haspopup="dialog"
        aria-label={`Local worker status: ${label}. Show processing details.`}
        onClick={() => setIsOpen((open) => !open)}
        className={`rounded border px-2.5 py-1.5 text-xs hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${statusClasses[status.status]}`}
      >
        Local Worker · {label}
      </button>

      <div
        ref={popoverRef}
        id="local-processing-popover"
        role="dialog"
        aria-labelledby="local-processing-title"
        tabIndex={-1}
        hidden={!isOpen}
        className="absolute left-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-800 shadow-xl shadow-slate-900/20"
      >
        <h2
          id="local-processing-title"
          className="text-sm font-semibold text-slate-900"
        >
          Local processing &amp; data
        </h2>

        <section>
          <h3 className="font-semibold text-slate-900">Execution</h3>
          <p className="mt-0.5 text-slate-700">
            Tokenization and payload analysis run locally in your browser via a
            Web Worker.
          </p>
        </section>

        <section>
          <h3 className="font-semibold text-slate-900">Network requests</h3>
          <p className="mt-0.5 text-slate-700">
            The optimizer does not intentionally send payloads to a backend API.
            Initial page and asset loads may make network requests, and browser
            extensions can make their own requests.
          </p>
        </section>

        <section>
          <h3 className="font-semibold text-slate-900">Storage</h3>
          <p className="mt-0.5 text-slate-700">
            Payloads and edits stay in page memory for this session; this app
            does not persist them to localStorage, IndexedDB, or server logs.
            Editor drafts are not persisted.
          </p>
        </section>

        <section aria-live="polite">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-slate-900">Worker status</h3>
            <span
              className={`rounded border px-1.5 py-0.5 text-xs uppercase ${statusClasses[status.status]}`}
            >
              {label}
            </span>
          </div>
          <dl className="mt-1 space-y-1 text-slate-700">
            <div className="flex justify-between gap-3">
              <dt>Encoding</dt>
              <dd className="text-right">
                {status.status === 'fallback'
                  ? `byte_estimator (requested ${status.encoding})`
                  : status.encoding}
              </dd>
            </div>
            <div>
              <dt className="text-slate-600">Initialization result</dt>
              <dd className="break-words">{status.initMessage}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>Last run</dt>
              <dd className="text-right">
                {typeof lastRunDurationMs === 'number' &&
                Number.isFinite(lastRunDurationMs) &&
                lastRunDurationMs >= 0
                  ? `${lastRunDurationMs} ms${lastRunWasFallback ? ' (fallback run)' : ''}`
                  : '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>Last initialized</dt>
              <dd className="text-right">{formatLastInit(status.lastInitAt)}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}

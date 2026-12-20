import { useEffect, useRef, type RefObject } from 'react';

interface AboutModalProps {
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}

export function AboutModal({ onClose, returnFocusRef }: AboutModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusableElements =
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
        );
      if (!focusableElements?.length) {
        event.preventDefault();
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      returnFocusRef.current?.focus();
    };
  }, [onClose, returnFocusRef]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        id="about-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-modal-title"
        className="max-h-[min(90vh,48rem)] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 text-slate-800 shadow-2xl shadow-slate-900/20"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2
            id="about-modal-title"
            className="text-lg font-semibold text-slate-900"
          >
            About LLM &amp; MCP Payload Optimizer
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Close About dialog"
            onClick={onClose}
            className="rounded px-2 py-1 text-xl leading-none text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-600"
          >
            ×
          </button>
        </div>

        <div className="space-y-4 text-sm leading-relaxed">
          <section>
            <h3 className="font-semibold text-slate-900">What it does</h3>
            <p className="mt-1 text-slate-700">
              Analyzes MCP <code>tools/list</code> schemas and{' '}
              <code>tools/call</code> runtime payloads to surface optimization
              opportunities, estimated savings, and copyable prompts for
              Claude/Cursor.
            </p>
          </section>

          <section>
            <h3 className="font-semibold text-slate-900">
              How estimates work
            </h3>
            <p className="mt-1 text-slate-700">
              Bytes are measured directly; token counts are tokenizer-estimated,
              not provider-reported billing tokens. Monthly costs are modeled
              at the selected preset and cache hit ratio.
            </p>
          </section>

          <section>
            <h3 className="font-semibold text-slate-900">
              Privacy &amp; local processing
            </h3>
            <p className="mt-1 text-slate-700">
              Analysis runs in your browser via a Web Worker, and payloads stay
              in session memory without intentional backend uploads. Initial
              page or asset loading and browser extensions may still make
              network requests.
            </p>
          </section>

          <section>
            <h3 className="font-semibold text-slate-900">
              Limitations &amp; risk labels
            </h3>
            <p className="mt-1 text-slate-700">
              Breaking schema changes are labeled{' '}
              <strong>Contract change</strong>. Whitespace minification is
              labeled <strong>Semantics-preserving</strong> and is
              runtime-dependent. Verify tool-selection accuracy after editing
              descriptions.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

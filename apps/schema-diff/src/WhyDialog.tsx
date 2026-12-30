import { useId, useRef, type ReactNode } from 'react';

/** A link that opens an explanation on the page. */
export function WhyDialog({ title, label = 'Why this happens', children }: {
  title: string;
  label?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="provider-why" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        {label}
      </button>
      <dialog
        ref={dialog}
        className="automation-dialog"
        aria-labelledby={titleId}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="automation-dialog-content">
          <div className="automation-dialog-heading">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="button dialog-close" aria-label="Close" onClick={() => dialog.current?.close()}>
              ×
            </button>
          </div>
          <div className="why-text">
            {children}
          </div>
        </div>
      </dialog>
    </>
  );
}

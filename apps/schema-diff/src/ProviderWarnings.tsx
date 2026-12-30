import { useRef } from 'react';
import type { ProviderFinding, ProviderWarning } from '@plaindebug/core';

const maxFindingsShown = 5;

export function ProviderWarnings({ warnings }: { warnings: readonly ProviderWarning[] }) {
  if (!warnings.length) return null;
  return (
    <section id="provider-warnings" className="diff-panel" aria-labelledby="provider-warnings-title" tabIndex={-1}>
      <div className="provider-heading">
        <p className="eyebrow">NEW TOOL LIST</p>
        <h2 id="provider-warnings-title">Provider warnings</h2>
        <p>
          One refused tool can make a provider reject the whole request. <WhyDialog />
        </p>
      </div>
      <div className="change-list">
        {warnings.map((warning) => <WarningRow key={warning.rule} warning={warning} />)}
      </div>
    </section>
  );
}

function WarningRow({ warning }: { warning: ProviderWarning }) {
  const { providers, problem, fix, basis, sources, checked, findings } = warning;
  const hidden = findings.slice(maxFindingsShown);
  return (
    <article className="change-row">
      <span className="change-badge provider">Warning</span>
      <div className="change-content provider-content">
        <strong>{problem}</strong>
        <p>Likely to be refused by {providers.join(' and ')}. {fix}.</p>
        <FindingList findings={findings.slice(0, maxFindingsShown)} />
        {hidden.length > 0 && (
          <details>
            <summary>Show {hidden.length} more</summary>
            <FindingList findings={hidden} />
          </details>
        )}
        <p className="provider-evidence">
          {basis === 'documented' ? 'In the official docs' : 'Known from error reports'}, last checked {checked}:{' '}
          {sources.map((source, index) => (
            <span key={source}>
              {index > 0 && ', '}
              <a href={source} target="_blank" rel="noreferrer">{new URL(source).hostname}</a>
            </span>
          ))}
        </p>
      </div>
    </article>
  );
}

function WhyDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="provider-why" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        Why this happens
      </button>
      <dialog
        ref={dialog}
        className="automation-dialog"
        aria-labelledby="why-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="automation-dialog-content">
          <div className="automation-dialog-heading">
            <h2 id="why-title">Why a valid tool can be refused</h2>
            <button type="button" className="button dialog-close" aria-label="Close" onClick={() => dialog.current?.close()}>
              ×
            </button>
          </div>
          <div className="why-text">
            <p>
              MCP is the shared standard for describing tools. Anthropic and OpenAI each add rules of
              their own, and some are stricter. A tool can follow MCP and still break one of them.
            </p>
            <h3>What goes wrong</h3>
            <p>
              Your app sends the whole tool list with each question. If one tool breaks a rule, the
              provider can reject the request, so the AI stops answering even when nobody needed that tool.
            </p>
            <h3>How sure are these warnings?</h3>
            <p>
              Each one says whether the rule is in the provider's official docs or known only from error
              reports, and when we last checked. We have not tested them against the providers
              ourselves. Rules can change, so treat a warning as something to check, not a verdict.
            </p>
            <h3>No warnings?</h3>
            <p>That is a good sign, not a guarantee. Providers have other rules that we do not check.</p>
          </div>
        </div>
      </dialog>
    </>
  );
}

function FindingList({ findings }: { findings: readonly ProviderFinding[] }) {
  return (
    <ul className="provider-findings">
      {findings.map(({ tool, detail, isNew }) => (
        <li key={JSON.stringify([tool, detail])}>
          {tool !== undefined && <code>{tool}</code>}
          {detail !== undefined && <span>{detail}</span>}
          {isNew && <span className="provider-new">New</span>}
        </li>
      ))}
    </ul>
  );
}

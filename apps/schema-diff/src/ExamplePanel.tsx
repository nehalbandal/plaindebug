import { useMemo, useState } from 'react';
import { checkExample, revealHidden, type ExampleCheck, type ExampleFit, type JsonValue } from '@plaindebug/core';

type Checked = Extract<ExampleCheck, { status: 'checked' }>;

const maxProblemsShown = 10;

/** What the result means, in the words of someone who has to decide about the change. */
function describe({ kind, tool, before, after }: Checked): { badge: string; style: string; title: string; note: string } {
  const isCall = kind === 'call';
  const it = isCall ? 'call' : 'answer';
  if (!after) {
    return {
      badge: 'Breaks',
      style: 'breaking',
      title: isCall ? `The new version has no tool named ${tool}` : 'The new version has no response schema',
      note: isCall ? 'Calls like this one will fail.' : 'Nothing makes the AI answer in this shape any more.',
    };
  }
  const fitsNew = !after.problems.length;
  const fitsOld = before !== undefined && !before.problems.length;
  if (fitsNew && (fitsOld || !before)) {
    // What the old version ignored as well did not change.
    const lost = before ? after.ignored.filter((path) => !before.ignored.includes(path)) : [];
    if (lost.length) {
      return {
        badge: 'Look',
        style: 'provider',
        title: `This ${it} still fits, but the new version no longer describes ${lost.join(', ')}`,
        note: isCall
          ? 'The tool can ignore what it does not know, without an error.'
          : 'New answers may leave this out.',
      };
    }
    return {
      badge: 'Fits',
      style: 'additive',
      title: before ? `This ${it} fits both versions` : `This ${it} fits the new version. The old one did not have it`,
      note: isCall
        ? 'Other calls can still break, so check the changes above too.'
        : 'The AI may now also answer in ways your code does not expect, so check the changes above too.',
    };
  }
  if (fitsNew) {
    return {
      badge: isCall ? 'Fits' : 'Look',
      style: isCall ? 'additive' : 'provider',
      title: `This ${it} fits only the new version`,
      note: isCall
        ? 'The old version would have refused it.'
        : 'Code written for the old version may not be able to read it.',
    };
  }
  return fitsOld || !before
    ? {
      // An answer can also stop fitting because of a harmless change, such as a new field.
      badge: isCall ? 'Breaks' : 'Look',
      style: isCall ? 'breaking' : 'provider',
      title: `This ${it} ${before ? 'no longer fits the new version' : 'does not fit the new version'}`,
      note: isCall
        ? 'The new version can refuse calls like this one.'
        : 'New answers will look different. Check that your code can read them.',
    }
    : {
      badge: 'Look',
      style: 'provider',
      title: `This ${it} fits neither version`,
      note: 'Check that it belongs to these files.',
    };
}

export function ExamplePanel({ baseline, candidate, isResponse, text, example, sample, onChange }: {
  baseline?: JsonValue;
  candidate?: JsonValue;
  isResponse: boolean;
  text: string;
  example: { value?: JsonValue; error?: string };
  sample?: string;
  onChange: (text: string) => void;
}) {
  const [tool, setTool] = useState('');
  const { value, error } = example;
  const result = useMemo(
    () => baseline === undefined || candidate === undefined || text.trim() === '' || value === undefined
      ? undefined
      : checkExample(baseline, candidate, value, { responseSchema: isResponse, tool }),
    [baseline, candidate, text, value, isResponse, tool],
  );
  const tools = result?.status === 'choose-tool' ? result.tools
    : result?.status === 'checked' ? result.tools : undefined;

  return (
    <details className="diff-panel example-panel">
      <summary>
        {isResponse ? 'Will a real AI answer still fit after this change?' : 'Will a real tool call still work after this change?'}
      </summary>
      <p className="example-intro">
        {isResponse
          ? 'Paste an answer the AI really gave you, for example from your logs. We check it against the old and the new version, and show what is different.'
          : 'Paste something an AI really sent to your tool, for example from your logs. We check it against the old and the new version, and show what would go wrong.'}
      </p>
      <div className="example-body">
        <div className="editor-card example-editor">
          <label className="visually-hidden" htmlFor="example-json">Paste one real tool call or AI answer</label>
          <textarea
            id="example-json"
            spellCheck={false}
            value={text}
            placeholder={isResponse
              ? 'Paste one real answer, or the whole reply from OpenAI or Anthropic'
              : 'Paste one real tool call, or only its arguments'}
            onChange={(event) => onChange(event.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby="example-status"
          />
          <div id="example-status" className={`editor-status ${error ? 'error-text' : ''}`}>
            {error ? `⚠ ${error}` : 'Checked in this tab, like the files above'}
          </div>
        </div>
        <div className="example-actions">
          {sample !== undefined && text !== sample && (
            <button type="button" className="button button-small" onClick={() => onChange(sample)}>
              Try a sample {isResponse ? 'answer' : 'call'}
            </button>
          )}
          {text !== '' && (
            <button type="button" className="button button-small" onClick={() => onChange('')}>Clear example</button>
          )}
          {tools && tools.length > 1 && (
            <label className="version-choice">
              These arguments are for
              <select value={tools.includes(tool) ? tool : ''} onChange={(event) => setTool(event.target.value)}>
                <option value="" disabled>Choose a tool</option>
                {tools.map((name) => <option key={name} value={name}>{revealHidden(name)}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>
      <div aria-live="polite">
        {text.trim() !== '' && !error && (baseline === undefined || candidate === undefined) && (
          <p className="example-message">Fix the JSON errors above to test this example.</p>
        )}
        {result?.status === 'cannot-check' && <p className="example-message">{revealHidden(result.reason)}</p>}
        {result?.status === 'choose-tool' && (
          <p className="example-message">Choose which tool these arguments are for.</p>
        )}
        {result?.status === 'checked' && <Result result={result} />}
      </div>
    </details>
  );
}

function Result({ result }: { result: Checked }) {
  const { before, after } = result;
  const { badge, style, title, note } = describe(result);
  const unchecked = [...new Set([...(before?.unchecked ?? []), ...(after?.unchecked ?? [])])];
  return (
    <div className="change-list">
      <article className="change-row">
        <span className={`change-badge ${style}`}>{badge}</span>
        <div className="change-content provider-content">
          <strong>{revealHidden(title)}</strong>
          <p>{note}</p>
          <Problems name="new" fit={after} />
          <Problems name="old" fit={before} />
          {after && after.defaulted.length > 0 && (
            <p>
              Left out, but the new version has a default for it: {revealHidden(after.defaulted.join(', '))}. Check
              that your server fills it in.
            </p>
          )}
          {unchecked.length > 0 && <p>Not checked: {unchecked.join(', ')}. We do not test these schema rules.</p>}
        </div>
      </article>
    </div>
  );
}

function Problems({ name, fit }: { name: 'old' | 'new'; fit?: ExampleFit }) {
  if (!fit?.problems.length) return null;
  const { problems } = fit;
  return (
    <div className="example-problems">
      <h3>What does not fit the {name} version</h3>
      <ul className="provider-findings">
        {problems.slice(0, maxProblemsShown).map(({ path, message }) => (
          <li key={`${path}\n${message}`}>
            <code>{revealHidden(path) || 'the whole example'}</code>
            <span>{revealHidden(message)}</span>
          </li>
        ))}
      </ul>
      {problems.length > maxProblemsShown && <p>And {problems.length - maxProblemsShown} more.</p>}
    </div>
  );
}

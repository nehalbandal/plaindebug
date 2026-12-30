import type { HiddenCharacters } from '@plaindebug/core';
import { WhyDialog } from './WhyDialog';

const maxFindingsShown = 5;
const code = /(\[U\+[0-9A-F]{4,6}\])/;

export function HiddenCharactersPanel({ findings }: { findings: readonly HiddenCharacters[] }) {
  if (!findings.length) return null;
  const more = findings.slice(maxFindingsShown);
  return (
    <section id="hidden-characters" className="diff-panel" aria-labelledby="hidden-characters-title" tabIndex={-1}>
      <div className="provider-heading">
        <p className="eyebrow">NEW TOOL LIST</p>
        <h2 id="hidden-characters-title">Hidden characters</h2>
        <div className="panel-intro">
          These texts contain characters that you cannot see but an AI still reads.{' '}
          <WhyDialog title="Why hidden characters matter" label="Why this matters">
            <p>
              Some characters take up no space on screen. An AI still receives them with the rest of
              the text, so a tool can say something to the AI that a person reviewing it never sees.
            </p>
            <h3>Is it always an attack?</h3>
            <p>
              No. Many are left over from copying text out of a web page or document. A message
              spelled out in tag characters is different: that does not happen by accident.
            </p>
            <h3>What to do</h3>
            <p>
              If the tool is yours, delete the characters and type that part again. If it is someone
              else's, find out why they are there before you use the new version.
            </p>
            <h3>What is not flagged</h3>
            <p>
              Emoji, and languages that need these characters, such as Persian, Hindi and Arabic. We
              also do not judge visible text, so a plainly written bad instruction is not flagged.
            </p>
          </WhyDialog>
        </div>
      </div>
      <div className="change-list">
        {findings.slice(0, maxFindingsShown).map((finding) => <HiddenRow key={finding.path + finding.text} finding={finding} />)}
        {more.length > 0 && (
          <details className="more-rows">
            <summary>Show {more.length} more</summary>
            {more.map((finding) => <HiddenRow key={finding.path + finding.text} finding={finding} />)}
          </details>
        )}
      </div>
    </section>
  );
}

function HiddenRow({ finding }: { finding: HiddenCharacters }) {
  const { path, characters, message, text, isNew } = finding;
  return (
    <article className="change-row">
      <span className="change-badge provider">Hidden</span>
      <div className="change-content provider-content">
        <strong>{path}</strong> {isNew && <span className="provider-new">New</span>}
        <p>{characters.map(({ kind, count }) => `${kind} ×${count}`).join(', ')}</p>
        {message && <p>They spell: <strong>{message}</strong></p>}
        <p className="hidden-text">
          {excerpt(text).split(code).map((part, index) => (index % 2 ? <mark key={index}>{part}</mark> : part))}
        </p>
      </div>
    </article>
  );
}

// The part of the text around the first hidden character.
function excerpt(text: string) {
  const start = Math.max(0, text.search(code) - 60);
  const end = start + 180;
  // Do not cut a code in half.
  const shown = text.slice(start, end).replace(/\[(?:U(?:\+[0-9A-F]*)?)?$/, '');
  return `${start > 0 ? '…' : ''}${shown}${end < text.length ? '…' : ''}`;
}

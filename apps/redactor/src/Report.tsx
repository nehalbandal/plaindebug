import type { CleanedText } from '@plaindebug/core';
import { previewOf } from './textFile';

const formatNotes: Record<CleanedText['format'], string> = {
  json: 'read as JSON.',
  har: 'read as a HAR file. Pictures and other content that cannot be checked are always taken out.',
  jsonl: 'read as JSON Lines.',
  text: 'read as plain text. A secret may be missed when its name is on another line.',
};
const number = (value: number) => value.toLocaleString('en-US');

/** What was hidden, by kind and line, and the cleaned text. */
export function Report({ cleaned, includePii }: { cleaned: CleanedText; includePii: boolean }) {
  const { format, hidden, lineCount, text } = cleaned;
  const preview = previewOf(text);
  return (
    <>
      <p className="report-format">{number(lineCount)} {lineCount === 1 ? 'line' : 'lines'}, {formatNotes[format]}</p>
      {hidden.length === 0 ? (
        <p className="report-empty">We found nothing to hide. That does not mean that nothing is there.</p>
      ) : (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Hidden</th>
                  <th scope="col">Places</th>
                  <th scope="col">Different values</th>
                  <th scope="col">First lines</th>
                </tr>
              </thead>
              <tbody>
                {hidden.map(({ category, count, different, lines }) => (
                  <tr key={category}>
                    <td>{category}</td>
                    <td>{number(count)}</td>
                    <td>{number(different)}</td>
                    <td>{lines.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="report-hint">
            The same value always gets the same label, such as [SECRET_1], so others can still follow what happened.
          </p>
        </>
      )}
      <p className="report-warning">
        <strong>Read it before you share it.</strong>{' '}
        {includePii
          ? 'We hide user names only in folder paths, such as /home/maya, and file listings. We do not hide other names or street addresses.'
          : 'Personal data, such as emails and phone numbers, is not hidden.'}
      </p>
      <pre tabIndex={0} aria-label="Cleaned text">{preview.text}</pre>
      {preview.isCut && <p className="report-hint">This is only the start. Copy or download it to read the rest.</p>}
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import { decodeText } from '@plaindebug/core';
import { Report } from './Report';
import { SAMPLES } from './samples';
import { cleanedFileName, maxEditorLength, maxFileBytes } from './textFile';
import { useCleanedText } from './useCleanedText';

export default function App() {
  const [source, setSource] = useState(SAMPLES[0].text);
  const [fileName, setFileName] = useState<string>();
  const [fileError, setFileError] = useState('');
  const [includePii, setIncludePii] = useState(true);
  const [message, setMessage] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const { result: cleaned, error } = useCleanedText(source, includePii);
  const isLarge = source.length > maxEditorLength;
  const sample = SAMPLES.find(({ text }) => text === source);

  // Typing keeps the name of the opened file. Anything else replaces it.
  const changeSource = (text: string, name?: string) => {
    setSource(text);
    setFileName(name);
    setFileError('');
    setMessage('');
  };

  const openFile = async (file: File) => {
    if (file.size > maxFileBytes) {
      setFileError(`${file.name} is larger than 50 MB. Cut out the part that shows the problem and open that.`);
      return;
    }
    try {
      const text = decodeText(new Uint8Array(await file.arrayBuffer()));
      if (text === undefined) setFileError(`${file.name} is not a text file.`);
      else changeSource(text, file.name);
    } catch (readError) {
      setFileError(`Could not read ${file.name}: ${readError instanceof Error ? readError.message : 'unknown error'}`);
    }
  };

  // The whole window accepts a file, because the browser leaves the page to open one that is dropped elsewhere.
  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      setIsDraggingFile(true);
    };
    const onDragLeave = (event: DragEvent) => {
      // Moving between elements also fires this. Only leaving the window has no next element.
      if (!event.relatedTarget) setIsDraggingFile(false);
    };
    const onDrop = (event: DragEvent) => {
      setIsDraggingFile(false);
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      const file = event.dataTransfer.files[0];
      if (file) void openFile(file);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  });

  const copy = async () => {
    if (!cleaned) return;
    try {
      await navigator.clipboard.writeText(cleaned.text);
      setMessage('Copied. Read it before you share it.');
    } catch (copyError) {
      setMessage(`Copy failed: ${copyError instanceof Error ? copyError.message : 'clipboard access was denied.'}`);
    }
  };

  const download = () => {
    if (!cleaned) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([cleaned.text], { type: 'text/plain' }));
    link.download = cleanedFileName(fileName, cleaned.format);
    link.click();
    URL.revokeObjectURL(link.href);
    setMessage(`Saved as ${link.download}. Read it before you share it.`);
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="PlainDebug home">
          <span className="brand-mark" aria-hidden="true">{'{ }'}</span>
          <span>PlainDebug <span className="brand-divider">/</span> Redactor</span>
        </a>
        <a className="button" href="/learn/payload-redaction/">Learn</a>
      </header>

      <section className="intro">
        <h1>Redactor</h1>
        <p>Hide secrets and personal data in a log, AI session file, HAR file or JSON before you share it.</p>
        <p className="trust-line">Runs in this tab. Nothing is uploaded. Verify in DevTools → Network.</p>
        <div className="examples" role="group" aria-label="Examples">
          <span>Try an example:</span>
          {SAMPLES.map(({ label, text }) => (
            <button
              key={label}
              type="button"
              className="button"
              aria-pressed={text === source}
              onClick={() => changeSource(text)}
            >
              {label}
            </button>
          ))}
        </div>
        {sample && <p className="example-note">{sample.note}</p>}
      </section>

      <div className="columns">
        <section className={isDraggingFile ? 'panel panel-drop' : 'panel'} aria-labelledby="original-title">
          <div className="panel-heading">
            <h2 id="original-title">Original</h2>
            <div className="actions">
              <input
                ref={fileInput}
                type="file"
                hidden
                aria-label="File to open"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  // So that the same file can be opened again after a change.
                  event.target.value = '';
                  if (file) void openFile(file);
                }}
              />
              <button type="button" className="button" onClick={() => fileInput.current?.click()}>Open or drag a file</button>
              <button type="button" className="button" onClick={() => changeSource('')}>Clear</button>
            </div>
          </div>
          {fileError && <p className="file-error" role="alert">{fileError}</p>}
          {isLarge && (
            <p className="large-note">
              {fileName ?? 'Your text'} is {(source.length / 1_000_000).toFixed(1)} MB, too large to show here. It is
              cleaned the same way.
            </p>
          )}
          <textarea
            aria-label="Paste a log, session file, HAR file or JSON"
            placeholder={isLarge ? 'Paste something else to replace it' : 'Paste a log, session file, HAR file or JSON, or drop a file here'}
            value={isLarge ? '' : source}
            rows={isLarge ? 4 : 20}
            spellCheck={false}
            data-gramm="false"
            onChange={(event) => changeSource(event.target.value, isLarge ? undefined : fileName)}
          />
          <label className="pii-choice">
            <input
              type="checkbox"
              checked={includePii}
              onChange={(event) => {
                setIncludePii(event.target.checked);
                setMessage('');
              }}
            />
            Also hide personal data and IDs, such as emails, phone numbers and IP addresses
          </label>
        </section>

        <section className="panel" aria-labelledby="cleaned-title">
          <div className="panel-heading">
            <h2 id="cleaned-title">Cleaned</h2>
            <div className="actions">
              <button type="button" className="button button-primary" disabled={!cleaned} onClick={() => void copy()}>Copy</button>
              <button type="button" className="button" disabled={!cleaned} onClick={download}>Download</button>
            </div>
          </div>
          <p className="message" role="status">{message}</p>
          {cleaned && <Report cleaned={cleaned} includePii={includePii} />}
          {!cleaned && (
            <p className="report-empty">
              {!source.trim()
                ? 'The cleaned copy appears here.'
                : error
                  ? `This text could not be cleaned: ${error}`
                  : 'Cleaning… A large file can take a few seconds.'}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

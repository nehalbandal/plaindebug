import { useMemo } from 'react';
import { compareText, revealHidden } from '@plaindebug/core';

const context = 60;

// Keeps the words next to a change and leaves out the rest of a long unchanged stretch.
function shorten(text: string, isFirst: boolean, isLast: boolean) {
  if (text.length <= context * 3) return text;
  const start = isFirst ? '' : text.slice(0, context).replace(/\S*$/, '');
  const end = isLast ? '' : text.slice(-context).replace(/^\S*/, '');
  return `${start}…${end}`;
}

export function TextChange({ before, after }: { before: string; after: string }) {
  // Hidden characters are written as codes first, so that adding one shows up as a change.
  const parts = useMemo(() => compareText(revealHidden(before), revealHidden(after)), [before, after]);
  return (
    <p className="text-change">
      {parts.map(({ kind, text }, index) => {
        if (kind === 'removed') return <del key={index}>{text}</del>;
        if (kind === 'added') return <ins key={index}>{text}</ins>;
        return <span key={index}>{shorten(text, index === 0, index === parts.length - 1)}</span>;
      })}
    </p>
  );
}

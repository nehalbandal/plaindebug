import { useEffect, useRef, useState } from 'react';
import type { CleanedText } from '@plaindebug/core';
import CleanWorker from './clean.worker?worker';
import type { CleanRequest, CleanResponse } from './clean.worker';

type State = CleanRequest & { result?: CleanedText; error?: string };

/**
 * Cleans the text in the background, so that a large file does not freeze the page. Returns
 * nothing while the result still belongs to older input, so that it cannot be shared by mistake.
 */
export function useCleanedText(source: string, includePii: boolean): { result?: CleanedText; error?: string } {
  const [state, setState] = useState<State | null>(null);
  const hasStarted = useRef(false);

  useEffect(() => {
    if (!source.trim()) return;
    let worker: Worker | undefined;
    const finish = (response: CleanResponse) => setState({ source, includePii, ...response });
    const timer = window.setTimeout(() => {
      hasStarted.current = true;
      try {
        worker = new CleanWorker();
      } catch (error) {
        finish({ error: error instanceof Error ? error.message : 'Unable to start the Web Worker.' });
        return;
      }
      worker.onmessage = ({ data }: MessageEvent<CleanResponse>) => finish(data);
      worker.onerror = (event) => finish({ error: event.message || 'The Web Worker encountered an error.' });
      worker.postMessage({ source, includePii } satisfies CleanRequest);
    }, hasStarted.current ? 150 : 0);
    // Stops work on text that was replaced meanwhile.
    return () => {
      window.clearTimeout(timer);
      worker?.terminate();
    };
  }, [source, includePii]);

  return state?.source === source && state.includePii === includePii ? state : {};
}

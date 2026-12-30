import { cleanText, type CleanedText } from '@plaindebug/core';

export interface CleanRequest {
  source: string;
  includePii: boolean;
}

export type CleanResponse = { result: CleanedText } | { error: string };

self.onmessage = (event: MessageEvent<CleanRequest>) => {
  const { source, includePii } = event.data;
  let response: CleanResponse;
  try {
    response = { result: cleanText(source, { includePii }) };
  } catch (error) {
    response = { error: error instanceof Error ? error.message : 'Unknown error' };
  }
  self.postMessage(response);
};

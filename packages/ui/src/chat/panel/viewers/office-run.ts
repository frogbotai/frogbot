import type { OfficeRequest, OfficeResult } from './office-read.js';

/** A worker that hasn't answered by then is stopped, and the viewer says the file is too large. */
export const OFFICE_TIMEOUT_MS = 20_000;

/**
 * Reads an Office file in a worker, so inflating and parsing never block the page. Calls
 * `onResult` once, with a `too-large` failure if the worker takes longer than 20 seconds. Returns a
 * function that stops it.
 */
export function runOffice(request: OfficeRequest, onResult: (result: OfficeResult) => void) {
  let done = false;
  let stop = () => {};

  const finish = (result: OfficeResult) => {
    if (done) return;

    done = true;
    clearTimeout(timer);
    stop();
    onResult(result);
  };

  const timer = setTimeout(() => finish({ error: 'too-large' }), OFFICE_TIMEOUT_MS);

  if (typeof Worker === 'undefined') {
    void import('./office-read.js').then(({ readOffice }) => readOffice(request)).then(finish);
  } else {
    const worker = new Worker(new URL('./office-worker.js', import.meta.url), { type: 'module' });

    stop = () => worker.terminate();
    worker.onmessage = (event: MessageEvent<OfficeResult>) => finish(event.data);
    worker.onerror = () => finish({ error: 'invalid' });
    worker.postMessage(request, [request.buffer]);
  }

  return () => {
    done = true;
    clearTimeout(timer);
    stop();
  };
}

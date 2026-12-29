import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';

const REQUEST_START = 'http.server.request.start';

/**
 * Returns a function that runs `run` outside any page render. The first request to a Next server
 * starts Payload, and what starts inside a render stays in it: there, a repeated `fetch` returns the
 * first response, so a job that polls a service would never see a new one. Node announces each later
 * request before Next handles it, so the next one gives a context outside every render.
 */
export function createDetached(): <T>(run: () => T) => T {
  let snapshot = AsyncLocalStorage.snapshot();

  const refresh = () => {
    snapshot = AsyncLocalStorage.snapshot();
    unsubscribe(REQUEST_START, refresh);
  };

  subscribe(REQUEST_START, refresh);

  return (run) => snapshot(run);
}

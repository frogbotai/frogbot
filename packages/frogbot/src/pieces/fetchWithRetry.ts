const maxRetries = 3;
const maxWaitSeconds = 120;

/**
 * Fetches, and on a 429, or a 503 with a `Retry-After` header, waits as long as the vendor asks and
 * tries again up to 3 times, then returns the last response whatever it is. `Retry-After` may be
 * seconds or a date; without a readable one the wait is `defaultWaitSeconds`, never over 120
 * seconds, and `init.signal` stops both the wait and the fetch.
 */
export async function fetchWithRetry(
  url: string | URL,
  init: RequestInit,
  { defaultWaitSeconds = 1 }: { defaultWaitSeconds?: number } = {},
): Promise<Response> {
  const signal = init.signal ?? undefined;

  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, init);
    const retryAfter = response.headers.get('retry-after');
    const limited = response.status === 429 || (response.status === 503 && retryAfter !== null);

    if (!limited || attempt === maxRetries) return response;

    await response.body?.cancel();
    await wait((secondsUntil(retryAfter) ?? defaultWaitSeconds) * 1000, signal);
  }
}

function secondsUntil(retryAfter: string | null): number | undefined {
  if (!retryAfter?.trim()) return undefined;

  const seconds = Number(retryAfter);
  const wanted = Number.isNaN(seconds) ? (Date.parse(retryAfter) - Date.now()) / 1000 : seconds;

  return Number.isFinite(wanted) ? Math.min(Math.max(wanted, 0), maxWaitSeconds) : undefined;
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();

    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error('Aborted.'));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);

    signal?.addEventListener('abort', abort, { once: true });
  });
}

import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchWithRetry } from '../../../../packages/frogbot/src/pieces/fetchWithRetry.js';

const url = 'https://api.example.com/items';

function stubFetch(...responses: Array<{ status: number; retryAfter?: string }>) {
  const fetch = vi.fn((_url: string | URL, _init: RequestInit) => {
    const { status, retryAfter } =
      responses[Math.min(fetch.mock.calls.length, responses.length) - 1];

    return Promise.resolve(
      new Response('body', { status, headers: retryAfter ? { 'retry-after': retryAfter } : {} }),
    );
  });

  vi.stubGlobal('fetch', fetch);

  return fetch;
}

async function expectWait(fetch: ReturnType<typeof stubFetch>, ms: number) {
  await vi.advanceTimersByTimeAsync(ms - 1);

  expect(fetch).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1);

  expect(fetch).toHaveBeenCalledTimes(2);
}

describe('fetchWithRetry', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('returns any other response at once', async () => {
    const fetch = stubFetch({ status: 500, retryAfter: '1' });
    const init = { method: 'POST', body: '{}' };

    await expect(fetchWithRetry(url, init)).resolves.toMatchObject({ status: 500 });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(url, init);
  });

  it.each([429, 503])('waits the seconds Retry-After asks for on a %i', async (status) => {
    vi.useFakeTimers();

    const fetch = stubFetch({ status, retryAfter: '2' }, { status: 200 });
    const pending = fetchWithRetry(url, {});

    await expectWait(fetch, 2_000);

    await expect(pending).resolves.toMatchObject({ status: 200 });
  });

  it('waits until a Retry-After date', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T00:00:00Z') });

    const fetch = stubFetch(
      { status: 429, retryAfter: 'Tue, 01 Dec 2026 00:00:05 GMT' },
      { status: 200 },
    );

    const pending = fetchWithRetry(url, {});

    await expectWait(fetch, 5_000);

    await expect(pending).resolves.toMatchObject({ status: 200 });
  });

  it.each([
    [undefined, undefined, 1_000],
    [undefined, 10, 10_000],
    ['soon', 3, 3_000],
    ['3600', undefined, 120_000],
  ])('with Retry-After %j and default %j waits %i ms', async (retryAfter, seconds, ms) => {
    vi.useFakeTimers();

    const fetch = stubFetch({ status: 429, retryAfter }, { status: 200 });
    const pending = fetchWithRetry(url, {}, seconds ? { defaultWaitSeconds: seconds } : undefined);

    await expectWait(fetch, ms);

    await expect(pending).resolves.toMatchObject({ status: 200 });
  });

  it('leaves a 503 without Retry-After to the caller', async () => {
    const fetch = stubFetch({ status: 503 });

    await expect(fetchWithRetry(url, {})).resolves.toMatchObject({ status: 503 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('returns the fourth 429 with its body unread', async () => {
    const fetch = stubFetch({ status: 429, retryAfter: '0' });
    const response = await fetchWithRetry(url, {});

    expect(fetch).toHaveBeenCalledTimes(4);
    expect(response.status).toBe(429);
    await expect(response.text()).resolves.toBe('body');
  });

  it('stops waiting when the signal aborts', async () => {
    const fetch = stubFetch({ status: 429, retryAfter: '60' });
    const controller = new AbortController();
    const pending = fetchWithRetry(url, { signal: controller.signal });

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    controller.abort(new Error('Stopped.'));

    await expect(pending).rejects.toThrow('Stopped.');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

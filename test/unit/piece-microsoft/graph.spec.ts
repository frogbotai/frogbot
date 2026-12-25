import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import {
  createGraphClient,
  MicrosoftGraphError,
} from '../../../packages/pieces/piece-microsoft/src/index.js';
import { calls, json, stubGraph } from '../piece-microsoft-outlook/fixtures.js';

const id = z.object({ id: z.string() });

const graph = createGraphClient({
  graphUrl: 'https://graph.microsoft.com',
  accessToken: () => 'user-token',
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('createGraphClient', () => {
  it("retries a 429 three times after Retry-After, then throws Graph's message", async () => {
    stubGraph(() =>
      json({ error: { code: 'TooManyRequests', message: 'Slow down.' } }, 429, {
        'retry-after': '0',
      }),
    );

    const error = await graph.request('/me/messages', id).catch((caught) => caught);

    expect(calls).toHaveLength(4);
    expect(error).toBeInstanceOf(MicrosoftGraphError);
    expect(error).toMatchObject({
      status: 429,
      code: 'TooManyRequests',
      message: 'Microsoft Graph request failed (429 TooManyRequests): Slow down.',
    });
  });

  it('succeeds when a 503 clears before the retries run out', async () => {
    let attempt = 0;

    stubGraph(() =>
      ++attempt < 3
        ? json({ error: { code: 'ServiceUnavailable', message: 'Busy.' } }, 503, {
            'retry-after': '0',
          })
        : json({ id: 'message' }),
    );

    await expect(graph.request('/me/messages/m1', id)).resolves.toEqual({
      id: 'message',
    });
    expect(calls).toHaveLength(3);
  });

  it('stops waiting for Retry-After when the request aborts', async () => {
    vi.useFakeTimers();

    stubGraph(() =>
      json({ error: { code: 'TooManyRequests', message: 'Slow down.' } }, 429, {
        'retry-after': '60',
      }),
    );

    const controller = new AbortController();
    const pending = graph
      .request('/me/messages', id, { signal: controller.signal })
      .catch((caught) => caught);

    await vi.advanceTimersByTimeAsync(1000);
    controller.abort(new Error('cancelled'));

    await expect(pending).resolves.toMatchObject({ message: 'cancelled' });
    expect(calls).toHaveLength(1);
  });

  it('keeps errors that are not throttling, without retrying', async () => {
    stubGraph(() => json({ error: { code: 'ErrorItemNotFound', message: 'Not found.' } }, 404));

    await expect(graph.request('/me/messages/x', id)).rejects.toMatchObject({
      status: 404,
      code: 'ErrorItemNotFound',
    });
    expect(calls).toHaveLength(1);
  });

  it('refuses URLs off the configured Graph origin, including a US cloud link on commercial', async () => {
    stubGraph(() => json({ value: [] }));

    for (const target of [
      'https://graph.microsoft.us/v1.0/me/messages',
      'https://evil.test/v1.0/me/messages',
      'https://user:pass@graph.microsoft.com/v1.0/me/messages',
      'https://graph.microsoft.com/beta/me/messages',
      '/../beta/me',
    ]) {
      await expect(graph.page(target, id)).rejects.toThrow('must stay within the configured cloud');
    }

    expect(calls).toHaveLength(0);
  });

  it('pages through @odata.nextLink and returns null on the last page', async () => {
    stubGraph((call) =>
      call.url.includes('skip=1')
        ? json({ value: [{ id: 'b' }] })
        : json({
            value: [{ id: 'a' }],
            '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/messages?skip=1',
          }),
    );

    const first = await graph.page('/me/messages', id, { query: { $top: 1 } });
    const last = await graph.page(first.nextLink!, id);

    expect(first).toEqual({
      value: [{ id: 'a' }],
      nextLink: 'https://graph.microsoft.com/v1.0/me/messages?skip=1',
      deltaLink: null,
    });
    expect(last).toEqual({ value: [{ id: 'b' }], nextLink: null, deltaLink: null });
    expect(calls[0]?.url).toBe('https://graph.microsoft.com/v1.0/me/messages?%24top=1');
  });

  it('lists every page with the caller’s signal, and the query on the first page only', async () => {
    stubGraph((call) =>
      call.url.includes('skip=1')
        ? json({ value: [{ id: 'b' }] })
        : json({
            value: [{ id: 'a' }],
            '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/messages?skip=1',
          }),
    );

    const fetch = vi.mocked(globalThis.fetch);
    const { signal } = new AbortController();
    const items = await graph.list('/me/messages', id, { query: { $top: 1 }, signal });

    expect(items).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(calls.map(({ url }) => url)).toEqual([
      'https://graph.microsoft.com/v1.0/me/messages?%24top=1',
      'https://graph.microsoft.com/v1.0/me/messages?skip=1',
    ]);
    expect(fetch.mock.calls.map(([, init]) => init?.signal)).toEqual([signal, signal]);
  });

  it('reads an empty reply as an empty object', async () => {
    stubGraph(() => new Response('', { status: 202 }));

    await expect(graph.request('/me/sendMail', z.object({}), { method: 'POST' })).resolves.toEqual(
      {},
    );
  });
});

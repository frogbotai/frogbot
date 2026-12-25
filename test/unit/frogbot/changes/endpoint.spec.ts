import type { Payload } from 'payload';
import { expect, it, vi } from 'vitest';

import { buildChangesEndpoint } from '../../../../packages/frogbot/src/changes/endpoint.js';
import { installChangesRuntime } from '../../../../packages/frogbot/src/changes/runtime.js';

function connecting() {
  const payload = { collections: {}, logger: { error: vi.fn() } } as unknown as Payload;

  const runtime = installChangesRuntime({
    db: { commitTransaction: vi.fn(), rollbackTransaction: vi.fn() } as never,
    payload,
  });

  const browser = new AbortController();
  const subscription = Promise.withResolvers<() => void>();
  const subscribe = vi.spyOn(runtime, 'subscribe').mockReturnValue(subscription.promise);

  const responding = buildChangesEndpoint().handler({
    headers: new Headers(),
    payload,
    searchParams: new URLSearchParams(),
    signal: browser.signal,
    user: { id: 1, collection: 'users' },
  } as never) as Promise<Response>;

  return {
    connect: subscription.resolve,
    leave: () => browser.abort(),
    responding,
    signOut: () => subscribe.mock.calls[0][0].close(),
  };
}

it.each([
  { who: 'a browser that left', end: 'leave' },
  { who: 'a person the server signed out', end: 'signOut' },
] as const)('ends the subscription of $who while it was still connecting', async ({ end }) => {
  const stream = connecting();
  const unsubscribe = vi.fn();

  stream[end]();
  stream.connect(unsubscribe);

  const response = await stream.responding;

  expect(await response.text()).toBe(': connected\n\n');
  expect(unsubscribe).toHaveBeenCalledOnce();
});

import type { Payload } from 'payload';
import { expect, it, vi } from 'vitest';

import { buildChangesEndpoint } from '../../../../packages/frogbot/src/changes/endpoint.js';
import { installChangesRuntime } from '../../../../packages/frogbot/src/changes/runtime.js';
import { kvPubSub } from '../../../../packages/frogbot/src/kv/types.js';

it('ends the stream of a browser that left while the subscription was still connecting', async () => {
  let connect: ((stop: () => Promise<void>) => void) | undefined;

  const payload = {
    collections: {},
    kv: {
      [kvPubSub]: true,
      publish: vi.fn(),
      subscribe: vi.fn(
        () =>
          new Promise<() => Promise<void>>((resolve) => {
            connect = resolve;
          }),
      ),
    },
    logger: { error: vi.fn(), warn: vi.fn() },
  } as unknown as Payload;

  installChangesRuntime({
    db: { commitTransaction: vi.fn(), rollbackTransaction: vi.fn() } as never,
    payload,
  });

  const browser = new AbortController();

  const responding = buildChangesEndpoint().handler({
    headers: new Headers(),
    payload,
    searchParams: new URLSearchParams(),
    signal: browser.signal,
    user: { id: 1, collection: 'users' },
  } as never) as Promise<Response>;

  await vi.waitFor(() => expect(connect).toBeDefined());

  browser.abort();
  connect!(async () => {});

  const response = await responding;

  expect(await response.text()).toBe(': connected\n\n');
});

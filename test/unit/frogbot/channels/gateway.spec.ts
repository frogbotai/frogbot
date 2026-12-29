import { setImmediate } from 'node:timers/promises';

import { describe, expect, it, onTestFinished, vi } from 'vitest';

import type { Adapter } from '../../../../packages/frogbot/node_modules/chat/dist/index.js';
import { ChannelGateway } from '../../../../packages/frogbot/src/channels/gateway.js';
import { ChannelHost } from '../../../../packages/frogbot/src/channels/host.js';
import { frogbotError } from '../../../../packages/frogbot/src/errors/catalog.js';
import { runKVLock } from '../../../../packages/frogbot/src/kv/lock.js';

function gatewayFixture(adapters: object[]) {
  let held = false;
  const kv = {
    acquireLock: vi.fn(() => {
      if (held) return Promise.resolve(null);

      held = true;

      return Promise.resolve({ key: 'gateway', token: 'owner' });
    }),
    extendLock: vi.fn(() => Promise.resolve(held)),
    releaseLock: vi.fn(() => {
      held = false;

      return Promise.resolve(true);
    }),
    lock: <T>(key: string, ttl: number, fn: Parameters<typeof runKVLock<T>>[0]['fn']) =>
      runKVLock({ kv, key, ttl, fn }),
  };

  const logger = { error: vi.fn() };
  const shutdown = vi.fn(async () => {});
  const frogbot = { kv, logger, getAPIURL: () => 'https://example.com/api' } as never;
  const bindings = new Map(
    adapters.map((adapter, index) => [
      String(index),
      { adapter, chat: { shutdown }, instance: { slug: String(index) } },
    ]),
  );

  return { bindings, frogbot, gateway: gatewayFor(frogbot, bindings), kv, logger, shutdown };
}

function gatewayFor(frogbot: object, bindings: Map<string, object> = new Map()) {
  return new ChannelGateway(frogbot as never, bindings as never);
}

function hostFor({
  bindings,
  frogbot,
}: Pick<ReturnType<typeof gatewayFixture>, 'bindings' | 'frogbot'>) {
  const host = new ChannelHost(frogbot);

  for (const [slug, binding] of bindings) {
    (host as unknown as { bindings: Map<string, unknown> }).bindings.set(slug, binding);
  }

  return host;
}

function exclusiveLock() {
  let held = false;

  return vi.fn(
    async (_key: string, _ttl: number, run: (args: { signal: AbortSignal }) => Promise<void>) => {
      if (held) {
        throw frogbotError('kv.lock-held');
      }

      held = true;

      try {
        await run({ signal: new AbortController().signal });
      } finally {
        held = false;
      }
    },
  );
}

describe('channel gateway listener', () => {
  it('elects one listener, forwards to canonical ingress, and permits takeover after drain', async () => {
    const drained = Promise.withResolvers<void>();
    const starts: Array<{ signal: AbortSignal; webhookUrl: string }> = [];
    const adapter = {
      name: 'gateway',
      startGatewayListener: vi.fn(
        async (_options: unknown, _duration: number, signal: AbortSignal, webhookUrl: string) => {
          starts.push({ signal, webhookUrl });

          await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
          await drained.promise;
        },
      ),
    } as unknown as Adapter;

    const kv = { lock: exclusiveLock() };
    const frogbot = {
      getAPIURL: () => 'https://example.com/api',
      kv,
    };

    const bindings = new Map([['discord', { adapter, instance: { slug: 'discord' } }]]);
    const first = gatewayFor(frogbot, bindings);
    const second = gatewayFor(frogbot, bindings);

    const firstController = new AbortController();
    const firstRun = first.listen({
      durationMs: 60_000,
      signal: firstController.signal,
    });

    await vi.waitFor(() => expect(starts).toHaveLength(1));

    await expect(second.listen({ durationMs: 60_000 })).resolves.toBe(false);

    firstController.abort();
    drained.resolve();

    await expect(firstRun).resolves.toBe(true);

    expect(starts[0].webhookUrl).toBe('https://example.com/api/webhooks/discord');

    const takeoverController = new AbortController();
    const takeover = second.listen({
      durationMs: 60_000,
      signal: takeoverController.signal,
    });

    await vi.waitFor(() => expect(starts).toHaveLength(2));

    takeoverController.abort();

    await expect(takeover).resolves.toBe(true);
  });

  it('does no KV work without a gateway adapter', async () => {
    const kv = { lock: vi.fn() };

    await expect(gatewayFor({ kv }).listen({ durationMs: 1000 })).resolves.toBe(false);

    expect(kv.lock).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'aborts and drains sibling listeners on failure (sync: %s)',
    async (sync) => {
      const failure = new Error('listener failed');
      const drain = Promise.withResolvers<void>();
      let listenerSignal: AbortSignal | undefined;
      const { gateway, kv } = gatewayFixture([
        {
          startGatewayListener: () => {
            if (sync) throw failure;

            return Promise.reject(failure);
          },
        },
        {
          startGatewayListener: async (
            _options: unknown,
            _duration: number,
            signal: AbortSignal,
          ) => {
            listenerSignal = signal;

            await drain.promise;
          },
        },
      ]);

      const run = gateway.listen({ durationMs: 60_000 });
      const result = run.catch((error: unknown) => error);

      onTestFinished(async () => {
        drain.resolve();

        await result;
      });

      await vi.waitFor(() => expect(listenerSignal?.aborted).toBe(true));

      expect(kv.releaseLock).not.toHaveBeenCalled();

      drain.resolve();

      expect(await result).toBe(failure);
      expect(kv.releaseLock).toHaveBeenCalledOnce();
    },
  );

  it('drains work registered by other background work before releasing the lease', async () => {
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    const registered = Promise.withResolvers<void>();
    const { gateway, kv } = gatewayFixture([
      {
        startGatewayListener: ({ waitUntil }: { waitUntil(task: Promise<void>): void }) => {
          waitUntil(
            first.promise.then(() => {
              waitUntil(second.promise);
              registered.resolve();
            }),
          );

          return Promise.resolve();
        },
      },
    ]);

    const run = gateway.listen({ durationMs: 60_000 });

    await vi.waitFor(() => expect(kv.acquireLock).toHaveBeenCalledOnce());

    first.resolve();
    await registered.promise;
    await setImmediate();

    onTestFinished(async () => {
      second.resolve();

      await run;
    });

    expect(kv.releaseLock).not.toHaveBeenCalled();

    second.resolve();

    await run;
  });

  it('waits for listener cleanup after losing the lease', async () => {
    vi.useFakeTimers();

    const started = Promise.withResolvers<void>();
    const drain = Promise.withResolvers<void>();
    let listenerSignal: AbortSignal | undefined;
    const { gateway, kv } = gatewayFixture([
      {
        startGatewayListener: async (_options: unknown, _duration: number, signal: AbortSignal) => {
          listenerSignal = signal;
          started.resolve();

          await drain.promise;
        },
      },
    ]);

    kv.extendLock.mockResolvedValue(false);

    let settled = false;
    const run = gateway.listen({ durationMs: 60_000 }).catch((error: unknown) => error);

    void run.then(() => {
      settled = true;
    });

    onTestFinished(async () => {
      drain.resolve();

      await run;

      vi.useRealTimers();
    });

    await started.promise;
    await vi.advanceTimersByTimeAsync(10_000);

    expect(listenerSignal?.aborted).toBe(true);
    expect(settled).toBe(false);

    drain.resolve();

    expect(await run).toMatchObject({ code: 'kv.lease-lost' });
  });

  it('aborts and drains a manually started listener before shutting down adapters', async () => {
    const started = Promise.withResolvers<void>();
    const drain = Promise.withResolvers<void>();
    let listenerSignal: AbortSignal | undefined;
    const fixture = gatewayFixture([
      {
        startGatewayListener: async (_options: unknown, _duration: number, signal: AbortSignal) => {
          listenerSignal = signal;
          started.resolve();

          await drain.promise;
        },
      },
    ]);

    const { shutdown } = fixture;
    const host = hostFor(fixture);

    const run = host.gateway.listen({ durationMs: 60_000 });

    await started.promise;

    const stopping = host.shutdown();

    onTestFinished(async () => {
      drain.resolve();

      await Promise.all([run, stopping]);
    });

    expect(listenerSignal?.aborted).toBe(true);
    expect(shutdown).not.toHaveBeenCalled();

    drain.resolve();

    await Promise.all([run, stopping]);

    expect(shutdown).toHaveBeenCalledOnce();
  });

  it('waits for lease release before shutting down adapters', async () => {
    const releasing = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const fixture = gatewayFixture([{ startGatewayListener: async () => {} }]);

    const { kv, shutdown } = fixture;
    const host = hostFor(fixture);

    kv.releaseLock.mockImplementation(async () => {
      releasing.resolve();

      await released.promise;

      return true;
    });

    const run = host.gateway.listen({ durationMs: 60_000 });

    await releasing.promise;

    const stopping = host.shutdown();

    await setImmediate();

    onTestFinished(async () => {
      released.resolve();

      await Promise.all([run, stopping]);
    });

    expect(shutdown).not.toHaveBeenCalled();

    released.resolve();

    await Promise.all([run, stopping]);

    expect(shutdown).toHaveBeenCalledOnce();
  });

  it('does not start a listener for an already aborted request', async () => {
    const startGatewayListener = vi.fn();
    const { gateway } = gatewayFixture([{ startGatewayListener }]);

    await expect(
      gateway.listen({
        durationMs: 60_000,
        signal: AbortSignal.abort(),
      }),
    ).resolves.toBe(true);

    expect(startGatewayListener).not.toHaveBeenCalled();
  });

  it('does not hide background failures when the caller aborts', async () => {
    const controller = new AbortController();
    const failure = new Error('forwarding failed');
    const { gateway } = gatewayFixture([
      {
        startGatewayListener: ({ waitUntil }: { waitUntil(task: Promise<void>): void }) => {
          waitUntil(Promise.reject(failure));
          controller.abort();

          return Promise.resolve();
        },
      },
    ]);

    await expect(
      gateway.listen({ durationMs: 60_000, signal: controller.signal }),
    ).rejects.toMatchObject({ errors: [failure] });
  });

  it('waits between cycles when a listener ends at once, and stops on abort', async () => {
    const startGatewayListener = vi.fn(() => setImmediate());
    const { gateway, kv } = gatewayFixture([{ startGatewayListener }]);
    const controller = new AbortController();
    const running = gateway.run(controller.signal);

    await vi.waitFor(() => expect(kv.releaseLock).toHaveBeenCalled());
    await setImmediate();

    expect(startGatewayListener).toHaveBeenCalledOnce();

    controller.abort();

    await running;
  }, 2_000);

  it('logs a failed listener and keeps running', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });

    onTestFinished(() => {
      vi.useRealTimers();
    });

    const failure = new Error('connection lost');
    const controller = new AbortController();
    const startGatewayListener = vi
      .fn()
      .mockImplementationOnce(() => {
        vi.setSystemTime(Date.now() + 10_000);

        return Promise.reject(failure);
      })
      .mockImplementationOnce(() => {
        controller.abort();

        return Promise.resolve();
      });

    const { gateway, logger } = gatewayFixture([{ startGatewayListener }]);

    await gateway.run(controller.signal);

    expect(startGatewayListener).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith({ err: failure }, expect.any(String));
  });
});

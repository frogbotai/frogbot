import { setTimeout } from 'node:timers/promises';

import type { Adapter } from 'chat';

import { isFrogBotError } from '../errors/isFrogBotError.js';
import type { FrogBot } from '../frogbot.js';
import type { ChannelBinding } from './types.js';
import { withBackgroundTasks } from './withBackgroundTasks.js';

const LEASE_KEY = 'channels:gateway:listener';
const LEASE_TTL = 30_000;
const RETRY_DELAY = 5_000;
const CYCLE_DURATION = 10 * 60_000;

type GatewayAdapter = Adapter & {
  startGatewayListener(
    options: { waitUntil(task: Promise<unknown>): void },
    durationMs?: number,
    signal?: AbortSignal,
    webhookUrl?: string,
  ): Promise<void>;
};

type ChannelGatewayListenerOptions = {
  durationMs: number;
  signal?: AbortSignal;
};

function isGatewayAdapter(adapter: Adapter): adapter is GatewayAdapter {
  return 'startGatewayListener' in adapter && typeof adapter.startGatewayListener === 'function';
}

/** Holds the connections of channels that need one, such as Discord, in one process at a time. */
export class ChannelGateway {
  private readonly controller = new AbortController();
  private readonly runs = new Set<Promise<boolean>>();
  private loop?: Promise<void>;

  constructor(
    private readonly frogbot: FrogBot,
    private readonly bindings: ReadonlyMap<string, ChannelBinding>,
  ) {}

  hasAdapters(): boolean {
    return [...this.bindings.values()].some(({ adapter }) => isGatewayAdapter(adapter));
  }

  start(): void {
    if (this.hasAdapters()) this.loop = this.run(this.controller.signal);
  }

  /** Holds the connections until `signal` aborts, starting cycles at least 5 seconds apart. */
  async run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const next = Date.now() + RETRY_DELAY;

      await this.listen({ durationMs: CYCLE_DURATION, signal }).catch((error: unknown) =>
        this.frogbot.logger.error(
          { err: error },
          '[frogbot] Channel gateway listener failed; retrying.',
        ),
      );

      await setTimeout(Math.max(0, next - Date.now()), undefined, { signal }).catch(() => {});
    }
  }

  /** Holds the connections for `durationMs`. `false` when no channel needs one or another process holds them. */
  async listen(options: ChannelGatewayListenerOptions): Promise<boolean> {
    const run = this.hold(options);

    this.runs.add(run);

    try {
      return await run;
    } finally {
      this.runs.delete(run);
    }
  }

  async shutdown(): Promise<void> {
    this.controller.abort();

    await this.loop;
    await Promise.allSettled(this.runs);
  }

  private async hold({ durationMs, signal }: ChannelGatewayListenerOptions): Promise<boolean> {
    if (!this.hasAdapters()) return false;

    const controller = new AbortController();
    let work: Promise<void> | undefined;

    try {
      await this.frogbot.kv.lock(LEASE_KEY, LEASE_TTL, ({ signal: leaseSignal }) => {
        const listenerSignal = AbortSignal.any([
          controller.signal,
          this.controller.signal,
          leaseSignal,
          AbortSignal.timeout(durationMs),
          ...(signal ? [signal] : []),
        ]);

        work = withBackgroundTasks('Channel gateway background work failed.', async (waitUntil) => {
          listenerSignal.throwIfAborted();

          const listeners = [...this.bindings.values()]
            .filter((binding): binding is ChannelBinding & { adapter: GatewayAdapter } =>
              isGatewayAdapter(binding.adapter),
            )
            .map(async ({ adapter, instance }) =>
              adapter.startGatewayListener(
                { waitUntil },
                durationMs,
                listenerSignal,
                `${this.frogbot.getAPIURL()}/webhooks/${instance.slug}`,
              ),
            );

          try {
            await Promise.all(listeners);
          } catch (error) {
            controller.abort(error);

            throw error;
          } finally {
            await Promise.allSettled(listeners);
          }
        });

        return work;
      });

      return true;
    } catch (error) {
      if (!work && isFrogBotError(error, 'kv.lock-held')) return false;

      const aborted = signal?.aborted || this.controller.signal.aborted;
      const abortError =
        (signal?.aborted && error === signal.reason) ||
        (this.controller.signal.aborted && error === this.controller.signal.reason) ||
        (error instanceof Error && error.name === 'AbortError');

      if (aborted && abortError) return true;

      throw error;
    } finally {
      controller.abort();

      if (work) await Promise.allSettled([work]);
    }
  }
}

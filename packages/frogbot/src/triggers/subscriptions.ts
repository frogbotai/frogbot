import { createHash, randomUUID } from 'node:crypto';

import { isFrogBotError } from '../errors/isFrogBotError.js';
import type { FrogBot } from '../frogbot.js';
import type { KVLockCallback } from '../kv/types.js';
import { pieceInstanceRuntime } from '../pieces/definePiece.js';
import type { PieceInstance } from '../pieces/types.js';
import { TRIGGER_SUBSCRIPTIONS_SLUG } from './collection.js';
import type { SubscriptionInput } from './input.js';
import { encodeSubscriptionInput, parseSubscriptionInput } from './input.js';
import type { TriggerSubscriber } from './types.js';

export type Subscription = {
  id: string | number;
  agent: string;
  piece: string;
  instance: string;
  trigger: string;
  input: SubscriptionInput;
  inputHash: string;
  state?: unknown;
  webhookUrl?: string | null;
  status: 'active' | 'error';
  cleanupPending?: boolean;
  enablePending?: boolean;
  enableAttempt?: string;
};

type SubscriptionRecovery = {
  id: Subscription['id'];
  attempt: string;
  state: unknown;
  disable?: () => Promise<void>;
  compensated: boolean;
};

export type SubscriptionEnableProps = {
  agent: string;
  instance: string;
  trigger: string;
  input?: unknown;
};

const hash = (input: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(input) ?? 'null')
    .digest('hex');

const matches = (subscription: Subscription, subscriber: TriggerSubscriber) =>
  subscription.agent === subscriber.agentSlug &&
  subscription.instance === subscriber.piece.slug &&
  subscription.trigger === subscriber.trigger.trigger.slug;

type TriggerState = {
  frogbot: FrogBot;
  recoveries: Map<string, SubscriptionRecovery>;
};

const states = new WeakMap<TriggerSubscriptions, TriggerState>();

function triggerState(subscriptions: TriggerSubscriptions): TriggerState {
  const state = states.get(subscriptions);

  if (!state) throw new Error('TriggerSubscriptions is not initialized');

  return state;
}

async function listSubscriptions({ frogbot }: TriggerState): Promise<Subscription[]> {
  const result = await frogbot.find({
    collection: TRIGGER_SUBSCRIPTIONS_SLUG,
    pagination: false,
    overrideAccess: true,
  });

  return result.docs as Subscription[];
}

export class TriggerSubscriptions {
  constructor(frogbot: FrogBot) {
    states.set(this, { frogbot, recoveries: new Map() });
  }

  async list(): Promise<Subscription[]> {
    return listSubscriptions(triggerState(this));
  }

  async enable(args: SubscriptionEnableProps): Promise<Subscription> {
    const triggers = triggerState(this);
    const { agent, instance, trigger } = args;

    return lock(triggers, async ({ signal }) => {
      const subscriber = subscribers(triggers).find(
        (candidate) =>
          candidate.agentSlug === agent &&
          candidate.piece.slug === instance &&
          candidate.trigger.trigger.slug === trigger,
      );

      if (!subscriber) {
        throw new Error(
          `[frogbot] Trigger '${instance}/${trigger}' is not mounted on agent '${agent}'.`,
        );
      }

      const input = encodeSubscriptionInput(
        Object.hasOwn(args, 'input') ? args.input : subscriber.trigger.input,
      );

      const baseURL = isWebhook(subscriber) ? await callbackBase(triggers) : '';
      const prior = (await listSubscriptions(triggers)).find((entry) => matches(entry, subscriber));

      return enableSubscription(triggers, { subscriber, input, prior, baseURL, signal });
    });
  }

  async disable(id: Subscription['id']): Promise<void> {
    const triggers = triggerState(this);

    await lock(triggers, async ({ signal }) => {
      const subscription = (await listSubscriptions(triggers)).find(
        (entry) => String(entry.id) === String(id),
      );

      if (subscription) await disableSubscription(triggers, { subscription, signal });
    });
  }

  async reconcile(): Promise<void> {
    const triggers = triggerState(this);

    try {
      await lock(triggers, async ({ signal }) => {
        const declared = subscribers(triggers);
        const baseURL = declared.some(isWebhook) ? await callbackBase(triggers) : '';
        const existing = await listSubscriptions(triggers);

        for (const subscriber of declared) {
          signal.throwIfAborted();

          try {
            await enableSubscription(triggers, {
              subscriber,
              input: encodeSubscriptionInput(subscriber.trigger.input),
              prior: existing.find((entry) => matches(entry, subscriber)),
              baseURL,
              signal,
            });
          } catch (error) {
            signal.throwIfAborted();
            warn(triggers, { action: 'enable', trigger: subscriber.trigger.trigger.slug, error });
          }
        }

        for (const subscription of existing) {
          signal.throwIfAborted();

          if (declared.some((subscriber) => matches(subscription, subscriber))) continue;

          try {
            await disableSubscription(triggers, { subscription, signal });
          } catch (error) {
            signal.throwIfAborted();
            warn(triggers, { action: 'disable', trigger: subscription.trigger, error });
          }
        }
      });
    } catch (error) {
      if (!isFrogBotError(error, 'kv.lock-held')) throw error;
    }
  }
}

function lock<T>(triggers: TriggerState, fn: KVLockCallback<T>): Promise<T> {
  return triggers.frogbot.kv.lock('trigger:reconcile', 60_000, async ({ signal }) => {
    for (const recovery of triggers.recoveries.values()) {
      await recoverAttempt(triggers, { recovery, signal });
    }

    return fn({ signal });
  });
}

function subscribers(triggers: TriggerState): TriggerSubscriber[] {
  return Object.values(triggers.frogbot.config._internal.triggers).flatMap(({ subscribers }) =>
    subscribers.filter(({ trigger }) => trigger.trigger.type !== 'app'),
  );
}

const isWebhook = (subscriber: TriggerSubscriber) => subscriber.trigger.trigger.type === 'webhook';

async function callbackBase(triggers: TriggerState): Promise<string> {
  const config = await triggers.frogbot.config._internal.payloadConfig;
  const serverURL = config.serverURL?.replace(/\/+$/, '');

  if (!serverURL) throw new Error('[frogbot] Trigger subscriptions require `serverURL`.');

  const api = (config.routes?.api ?? '/api').replace(/^\/+|\/+$/g, '');

  return `${serverURL}/${api ? `${api}/` : ''}webhooks`;
}

function lifecycle(instance: PieceInstance, slug: string) {
  const runtime = pieceInstanceRuntime(instance);
  const trigger = runtime.definition.triggers?.find((candidate) => candidate.slug === slug);

  if (trigger?.type === 'polling') return { runtime, trigger };

  if (
    trigger?.type !== 'webhook' ||
    typeof trigger.onEnable !== 'function' ||
    typeof trigger.onDisable !== 'function'
  ) {
    throw lifecycleUnavailable(instance, slug);
  }

  return { runtime, trigger };
}

const lifecycleUnavailable = (instance: PieceInstance, slug: string) =>
  new Error(
    `[frogbot] Lifecycle hooks for trigger '${instance.slug}/${slug}' are unavailable; subscription retained.`,
  );

async function enableSubscription(
  triggers: TriggerState,
  {
    subscriber,
    input,
    prior,
    baseURL,
    signal,
  }: {
    subscriber: TriggerSubscriber;
    input: SubscriptionInput;
    prior?: Subscription;
    baseURL: string;
    signal: AbortSignal;
  },
): Promise<Subscription> {
  signal.throwIfAborted();

  const instance = subscriber.piece;

  if (prior) assertResolved(prior);

  const { runtime, trigger } = lifecycle(instance, subscriber.trigger.trigger.slug);
  const parsedInput = parseSubscriptionInput({ schema: trigger.input, input });
  const declared = {
    agent: subscriber.agentSlug,
    piece: instance.piece,
    instance: instance.slug,
    trigger: trigger.slug,
    input,
    inputHash: hash(input),
    state: null,
    cleanupPending: false,
    enablePending: false,
  };

  if (trigger.type === 'polling') return enablePolling(triggers, { declared, prior, signal });

  const url = (id: Subscription['id']) =>
    `${baseURL}/${encodeURIComponent(instance.slug)}/${encodeURIComponent(String(id))}`;

  if (
    prior?.status === 'active' &&
    !prior.cleanupPending &&
    prior.piece === declared.piece &&
    prior.inputHash === declared.inputHash &&
    prior.webhookUrl === url(prior.id)
  ) {
    return prior;
  }

  if (prior) await cleanup(triggers, { subscription: prior, signal });

  let subscription = await write(triggers, {
    id: prior?.id,
    data: { ...declared, status: 'error' },
    signal,
  });

  const webhookUrl = url(subscription.id);
  const req = await triggers.frogbot.createRequest();

  signal.throwIfAborted();

  const client = await runtime.client({ req });

  signal.throwIfAborted();

  const context = {
    input: parsedInput,
    client,
    options: runtime.options,
    req,
    signal: req.signal ?? undefined,
  };

  const attempt = randomUUID();

  subscription = await write(triggers, {
    id: subscription.id,
    data: { webhookUrl, enableAttempt: attempt, enablePending: true },
    signal,
  });

  let state: unknown;

  try {
    state = await trigger.onEnable({ ...context, webhookUrl });
  } catch (error) {
    await recoverEnable(triggers, {
      recovery: { id: subscription.id, attempt, state: null, compensated: true },
      signal,
    });

    throw error;
  }

  try {
    return await write(triggers, {
      id: subscription.id,
      data: { state: state ?? null, status: 'active', enablePending: false },
      signal,
    });
  } catch (error) {
    await recoverEnable(triggers, {
      recovery: {
        id: subscription.id,
        attempt,
        state,
        compensated: false,
        disable: () => trigger.onDisable({ ...context, state }),
      },
      signal,
    });

    throw error;
  }
}

async function enablePolling(
  triggers: TriggerState,
  {
    declared,
    prior,
    signal,
  }: {
    declared: Omit<Subscription, 'id' | 'status'>;
    prior?: Subscription;
    signal: AbortSignal;
  },
): Promise<Subscription> {
  if (
    prior &&
    !prior.webhookUrl &&
    prior.piece === declared.piece &&
    prior.inputHash === declared.inputHash
  ) {
    return prior;
  }

  if (prior) await cleanup(triggers, { subscription: prior, signal });

  return write(triggers, {
    id: prior?.id,
    data: { ...declared, webhookUrl: null, status: 'active' },
    signal,
  });
}

function assertResolved(subscription: Subscription): void {
  if (subscription.enablePending && !subscription.cleanupPending) {
    throw new Error(
      `[frogbot] Subscription '${subscription.id}' has an unresolved enable attempt; retained without retry. Its provider outcome must be recovered or manually resolved before enabling or deleting it.`,
    );
  }
}

async function recoverEnable(
  triggers: TriggerState,
  {
    recovery,
    signal,
  }: {
    recovery: SubscriptionRecovery;
    signal: AbortSignal;
  },
): Promise<void> {
  triggers.recoveries.set(recovery.attempt, recovery);

  try {
    if (signal.aborted) await lock(triggers, () => undefined);
    else await recoverAttempt(triggers, { recovery, signal, verifyAttempt: false });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);

    warn(triggers, {
      action: 'recover enable for',
      trigger: String(recovery.id),
      error: triggers.recoveries.has(recovery.attempt)
        ? `${detail}. Recovery state remains in memory for the next lifecycle call; restarting before it is persisted may require manual provider cleanup.`
        : error,
    });
  }
}

async function recoverAttempt(
  triggers: TriggerState,
  {
    recovery,
    signal,
    verifyAttempt = true,
  }: {
    recovery: SubscriptionRecovery;
    signal: AbortSignal;
    verifyAttempt?: boolean;
  },
): Promise<void> {
  signal.throwIfAborted();

  if (verifyAttempt) {
    const subscription = (await listSubscriptions(triggers)).find(
      (entry) => entry.id === recovery.id,
    );

    signal.throwIfAborted();

    if (subscription?.enableAttempt !== recovery.attempt) {
      throw new Error(
        `[frogbot] Subscription '${recovery.id}' changed during enable recovery; the newer ledger will not be overwritten. Recovery state remains in memory and requires manual resolution.`,
      );
    }
  }

  const data = {
    status: 'error' as const,
    enablePending: false,
    state: recovery.state ?? null,
    cleanupPending: true,
  };

  if (!recovery.compensated && recovery.disable) {
    let persisted = false;

    try {
      await write(triggers, { id: recovery.id, data, signal });
      persisted = true;
    } catch (error) {
      signal.throwIfAborted();
      warn(triggers, { action: 'persist recovery state for', trigger: String(recovery.id), error });
    }

    signal.throwIfAborted();

    try {
      await recovery.disable();
      recovery.compensated = true;
    } catch (error) {
      signal.throwIfAborted();

      if (!persisted) await write(triggers, { id: recovery.id, data, signal });

      triggers.recoveries.delete(recovery.attempt);

      throw error;
    }
  }

  await write(triggers, {
    id: recovery.id,
    data: { status: 'error', state: null, cleanupPending: false, enablePending: false },
    signal,
  });

  triggers.recoveries.delete(recovery.attempt);
}

async function cleanup(
  triggers: TriggerState,
  { subscription, signal }: { subscription: Subscription; signal: AbortSignal },
): Promise<void> {
  assertResolved(subscription);

  if (
    !subscription.webhookUrl ||
    (subscription.status === 'error' && !subscription.cleanupPending && subscription.state == null)
  ) {
    return;
  }

  await write(triggers, {
    id: subscription.id,
    data: { status: 'error', cleanupPending: true },
    signal,
  });

  const instances = [
    ...Object.values(triggers.frogbot.config._internal.triggers).map(({ instance }) => instance),
    ...(triggers.frogbot.config.pieces?.instances ?? []),
  ];

  const instance = instances.find(
    (candidate) =>
      candidate.slug === subscription.instance && candidate.piece === subscription.piece,
  );

  if (!instance) {
    throw new Error(
      `[frogbot] Cannot clean up trigger '${subscription.instance}/${subscription.trigger}': its configured instance is unavailable. Credentials cannot be reconstructed from the database; subscription '${subscription.id}' retained. To retry cleanup, use the instance again in an agent's triggers, channels or tools, or in \`connections\`.`,
    );
  }

  const { runtime, trigger } = lifecycle(instance, subscription.trigger);

  if (trigger.type === 'polling') throw lifecycleUnavailable(instance, subscription.trigger);
  const input = parseSubscriptionInput({ schema: trigger.input, input: subscription.input });
  const req = await triggers.frogbot.createRequest();

  signal.throwIfAborted();

  const client = await runtime.appClient({ req });

  signal.throwIfAborted();

  await trigger.onDisable({
    input,
    state: subscription.state,
    client,
    options: runtime.options,
    req,
    signal: req.signal ?? undefined,
  });

  signal.throwIfAborted();
}

async function disableSubscription(
  triggers: TriggerState,
  { subscription, signal }: { subscription: Subscription; signal: AbortSignal },
): Promise<void> {
  await cleanup(triggers, { subscription, signal });

  signal.throwIfAborted();

  await triggers.frogbot.delete({
    collection: TRIGGER_SUBSCRIPTIONS_SLUG,
    id: subscription.id,
    overrideAccess: true,
  });
}

async function write(
  triggers: TriggerState,
  {
    id,
    data,
    signal,
  }: {
    id?: Subscription['id'];
    data: Partial<Omit<Subscription, 'id'>>;
    signal: AbortSignal;
  },
): Promise<Subscription> {
  signal.throwIfAborted();

  const args = { collection: TRIGGER_SUBSCRIPTIONS_SLUG, data, overrideAccess: true };
  const result =
    id === undefined
      ? await triggers.frogbot.create(args)
      : await triggers.frogbot.update({ ...args, id });

  signal.throwIfAborted();

  return result as Subscription;
}

function warn(
  triggers: TriggerState,
  {
    action,
    trigger,
    error,
  }: {
    action: string;
    trigger: string;
    error: unknown;
  },
): void {
  triggers.frogbot.logger.warn(
    `[frogbot] Could not ${action} trigger '${trigger}': ${error instanceof Error ? error.message : String(error)}`,
  );
}

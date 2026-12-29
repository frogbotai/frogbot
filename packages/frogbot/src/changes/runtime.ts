import { randomUUID } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';

import {
  type Config,
  createPayloadRequest,
  executeAuthStrategies,
  type Payload,
  type PayloadRequest,
} from 'payload';

import { isKVPubSub } from '../kv/index.js';
import type { RecordChange } from './types.js';

type ChangesUser = NonNullable<PayloadRequest['user']>;

export type ChangesSubscriber = {
  close: () => void;
  collections: ReadonlySet<string> | null;
  /** The subscribing request's headers, signed in again before each batch. */
  headers: Headers;
  send: (changes: RecordChange[]) => void;
};

export type ChangesRuntime = {
  record: (args: {
    change: RecordChange;
    transactionID: number | string | null | undefined;
  }) => void;
  /** Resolves once the subscriber also receives other instances' changes. */
  subscribe: (subscriber: ChangesSubscriber) => Promise<() => void>;
};

type ChangesState = ChangesRuntime & {
  close: () => Promise<void>;
  end: (args: { commit: boolean; transactionID: number | string }) => void;
  listen: () => Promise<unknown>;
};

const CHANNEL = 'frogbot:changes';
const GROUPS_PER_TURN = 10;

const globalRef = globalThis as {
  _frogbotChanges?: { runtimes: WeakMap<Payload, ChangesState>; wrapped: WeakSet<object> };
};

const { runtimes, wrapped } = (globalRef._frogbotChanges ??= {
  runtimes: new WeakMap(),
  wrapped: new WeakSet(),
});

export function getChangesRuntime(payload: Payload): ChangesRuntime | undefined {
  return runtimes.get(payload);
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    const group = groups.get(key(item));

    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }

  return groups;
}

function wants(subscriber: ChangesSubscriber, collection: string): boolean {
  return subscriber.collections === null || subscriber.collections.has(collection);
}

async function readable({
  changes,
  payload,
  user,
}: {
  changes: RecordChange[];
  payload: Payload;
  user: ChangesUser;
}): Promise<Set<RecordChange>> {
  const req = await createPayloadRequest({ payload, user });
  const allowed = new Set<RecordChange>();
  const byCollection = groupBy(changes, (change) => change.collection);

  await Promise.all(
    [...byCollection].map(async ([slug, list]) => {
      const read = payload.collections[slug]?.config.access.read;
      const access = read ? await read({ req, slug }) : Boolean(user);

      if (!access) return;

      const deletes = list.filter((change) => change.operation === 'delete');
      const writes = list.filter((change) => change.operation !== 'delete');

      for (const change of deletes) allowed.add(change);

      if (access === true || !writes.length) {
        for (const change of writes) allowed.add(change);

        return;
      }

      const found = await payload.find({
        collection: slug,
        depth: 0,
        overrideAccess: false,
        pagination: false,
        req,
        select: { id: true },
        trash: true,
        where: { id: { in: [...new Set(writes.map((change) => change.id))] } },
      });

      const ids = new Set(found.docs.map((doc) => String(doc.id)));

      for (const change of writes) if (ids.has(String(change.id))) allowed.add(change);
    }),
  );

  return allowed;
}

async function authenticate({
  headers,
  payload,
}: {
  headers: Headers;
  payload: Payload;
}): Promise<ChangesUser | null> {
  const { user } = await executeAuthStrategies({
    canSetHeaders: false,
    headers,
    isGraphQL: false,
    payload,
  });

  return user;
}

async function dispatch({
  events,
  fail,
  payload,
  subscribers,
}: {
  events: RecordChange[][];
  fail: (error: unknown) => void;
  payload: Payload;
  subscribers: ChangesSubscriber[];
}): Promise<void> {
  const byCredential = groupBy(subscribers, ({ headers }) => JSON.stringify([...headers]));
  const changes = events.flat();
  const sending: Promise<void>[] = [];

  const sendTo = async (group: ChangesSubscriber[]) => {
    const wanted = changes.filter((change) =>
      group.some((subscriber) => wants(subscriber, change.collection)),
    );

    if (!wanted.length) return;

    const user = await authenticate({ headers: group[0].headers, payload }).catch(fail);
    const allowed = user && (await readable({ changes: wanted, payload, user }).catch(fail));

    if (!allowed) {
      for (const subscriber of group) subscriber.close();

      return;
    }

    for (const subscriber of group) {
      for (const event of events) {
        const sent = event.filter(
          (change) => allowed.has(change) && wants(subscriber, change.collection),
        );

        if (sent.length) subscriber.send(sent);
      }
    }
  };

  for (const group of byCredential.values()) {
    if (sending.length && sending.length % GROUPS_PER_TURN === 0) await nextTurn();

    sending.push(sendTo(group).catch(fail));
  }

  await Promise.all(sending);
}

function isChange(value: unknown): value is RecordChange {
  return (
    typeof value === 'object' &&
    value !== null &&
    'collection' in value &&
    typeof value.collection === 'string' &&
    'id' in value &&
    (typeof value.id === 'string' || typeof value.id === 'number') &&
    'operation' in value &&
    (value.operation === 'create' ||
      value.operation === 'update' ||
      value.operation === 'delete') &&
    'updatedAt' in value &&
    typeof value.updatedAt === 'string'
  );
}

function isMessage(value: unknown): value is { changes: RecordChange[]; instance: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'instance' in value &&
    typeof value.instance === 'string' &&
    'changes' in value &&
    Array.isArray(value.changes) &&
    value.changes.every(isChange)
  );
}

function createChangesRuntime({ payload }: { payload: Payload }): ChangesState {
  const instance = randomUUID();
  const pending = new Map<number | string, RecordChange[]>();
  const subscribers = new Set<ChangesSubscriber>();
  const waiting: RecordChange[][] = [];
  let queue = Promise.resolve();
  let bus: Promise<(() => Promise<void>) | undefined> | undefined;

  const fail = (error: unknown) =>
    payload.logger.error({ err: error, msg: '[frogbot] Could not send record changes.' });

  const deliver = (changes: RecordChange[]) => {
    if (!subscribers.size) return;

    if (!waiting.length) {
      queue = queue
        .then(() =>
          dispatch({ events: waiting.splice(0), fail, payload, subscribers: [...subscribers] }),
        )
        .catch(fail);
    }

    waiting.push(changes);
  };

  const publish = (changes: RecordChange[]) => {
    deliver(changes);

    if (isKVPubSub(payload.kv)) {
      payload.kv.publish(CHANNEL, JSON.stringify({ changes, instance })).catch(fail);
    }
  };

  const receive = (message: string) => {
    let parsed: unknown;

    try {
      parsed = JSON.parse(message);
    } catch (error) {
      return fail(error);
    }

    if (!isMessage(parsed)) {
      return payload.logger.warn('[frogbot] Ignored a malformed record-changes message.');
    }

    if (parsed.instance !== instance) deliver(parsed.changes);
  };

  const state: ChangesState = {
    record({ change, transactionID }) {
      if (typeof transactionID !== 'number' && typeof transactionID !== 'string') {
        return publish([change]);
      }

      const changes = pending.get(transactionID);

      if (changes) changes.push(change);
      else pending.set(transactionID, [change]);
    },
    end({ commit, transactionID }) {
      const changes = pending.get(transactionID);

      pending.delete(transactionID);

      if (commit && changes?.length) publish(changes);
    },
    listen() {
      if (bus || !subscribers.size || !payload.kv || !isKVPubSub(payload.kv)) {
        return bus ?? Promise.resolve();
      }

      bus = payload.kv.subscribe(CHANNEL, receive).catch((error: unknown) => {
        fail(error);
        bus = undefined;

        return undefined;
      });

      return bus;
    },
    async subscribe(subscriber) {
      subscribers.add(subscriber);
      await state.listen();

      return () => {
        subscribers.delete(subscriber);
      };
    },
    async close() {
      const current = bus;

      bus = undefined;

      await (
        await current
      )?.();
    },
  };

  return state;
}

/** Holds each transaction's change events until it commits, and drops them when it rolls back. */
export function installChangesRuntime({
  db,
  payload,
}: {
  db: ReturnType<Config['db']['init']>;
  payload: Payload;
}): ChangesRuntime {
  const state = runtimes.get(payload) ?? createChangesRuntime({ payload });

  runtimes.set(payload, state);

  if (wrapped.has(db)) return state;

  wrapped.add(db);
  void state.listen();

  const end =
    (native: typeof db.commitTransaction, commit: boolean): typeof db.commitTransaction =>
    async (id) => {
      let committed = false;

      try {
        await native.call(db, id);
        committed = commit;
      } finally {
        state.end({ commit: committed, transactionID: await id });
      }
    };

  const nativeDestroy = db.destroy?.bind(db);

  db.commitTransaction = end(db.commitTransaction, true);
  db.rollbackTransaction = end(db.rollbackTransaction, false);

  db.destroy = async () => {
    await state.close();
    await nativeDestroy?.();
  };

  return state;
}

export function withChangesRuntime({ adapter }: { adapter: Config['db'] }): Config['db'] {
  return {
    ...adapter,
    init(args) {
      const db = adapter.init(args);

      installChangesRuntime({ db, payload: args.payload });

      return db;
    },
  };
}

import { randomUUID } from 'node:crypto';

import type { KVAdapter } from 'payload';

import { frogbotError } from '../errors/catalog.js';
import { runKVLock } from './lock.js';
import type { KV, KVAtomicAdapter, KVPubSubAdapter } from './types.js';
import { kvAtomic, kvPubSub } from './types.js';
import { validateKVTTL } from './validateTTL.js';

export function createKV({ adapter }: { adapter: KVAdapter }): KV {
  const atomic = (): KVAtomicAdapter => {
    if (!(kvAtomic in adapter) || adapter[kvAtomic] !== true) throw frogbotError('kv.unsupported');

    return adapter as KVAtomicAdapter;
  };

  const kv: KV = {
    clear: () => adapter.clear(),
    delete: (key) => adapter.delete(key),
    get: (key) => adapter.get(key),
    has: (key) => adapter.has(key),
    keys: () => adapter.keys(),
    async set(key, value, options) {
      if (options?.ttl === undefined) return adapter.set(key, value);
      validateKVTTL(options.ttl);
      await atomic().set(key, value, options);
    },
    async setIfAbsent(key, value, options) {
      if (options?.ttl !== undefined) validateKVTTL(options.ttl);

      return atomic().setIfAbsent(key, value, options);
    },
    async acquireLock(key, ttl) {
      validateKVTTL(ttl);
      const token = randomUUID();

      return (await atomic().setIfAbsent(key, token, { ttl })) ? { key, token } : null;
    },
    async extendLock(lock, ttl) {
      validateKVTTL(ttl);

      return atomic().extendLock(lock, ttl);
    },
    async releaseLock(lock) {
      return atomic().releaseLock(lock);
    },
    lock: (key, ttl, fn, options) => runKVLock({ kv, key, ttl, fn, wait: options?.wait }),
  };

  return kv;
}

/** Whether the adapter can carry messages between server instances. */
export function isKVPubSub(adapter: KVAdapter): adapter is KVPubSubAdapter {
  return kvPubSub in adapter && adapter[kvPubSub] === true;
}

import type { KVAdapter, KVStoreValue } from 'payload';

export const kvAtomic = Symbol.for('frogbot.kv.atomic');

export type KVSetOptions = { ttl?: number };

export type KVLockOptions = {
  /**
   * Milliseconds to wait for a held lock before throwing `kv.lock-held`. Defaults to `0`;
   * `Infinity` waits until the lock is free.
   */
  wait?: number;
};

export type KVLock = { readonly key: string; readonly token: string };

export type KVLockCallback<T> = (args: { signal: AbortSignal }) => Promise<T> | T;

export interface KVAtomicAdapter extends KVAdapter {
  readonly [kvAtomic]: true;
  set(key: string, value: KVStoreValue, options?: KVSetOptions): Promise<void>;
  setIfAbsent(key: string, value: KVStoreValue, options?: KVSetOptions): Promise<boolean>;
  extendLock(lock: KVLock, ttl: number): Promise<boolean>;
  releaseLock(lock: KVLock): Promise<boolean>;
}

export interface KVDatabaseAdapter extends KVAtomicAdapter {
  cleanup(): Promise<void>;
}

export interface KV extends Omit<KVAtomicAdapter, typeof kvAtomic> {
  acquireLock(key: string, ttl: number): Promise<KVLock | null>;
  lock<T>(key: string, ttl: number, fn: KVLockCallback<T>, options?: KVLockOptions): Promise<T>;
}

export const kvPubSub = Symbol.for('frogbot.kv.pubsub');

export type KVMessageHandler = (message: string) => void;

/** A KV adapter that also carries messages between server instances, as Redis pub/sub does. */
export interface KVPubSubAdapter extends KVAdapter {
  readonly [kvPubSub]: true;
  publish(channel: string, message: string): Promise<void>;
  /** Resolves once the subscription is live, with the function that ends it. */
  subscribe(channel: string, handler: KVMessageHandler): Promise<() => Promise<void>>;
}

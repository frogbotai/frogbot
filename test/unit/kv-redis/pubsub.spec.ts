import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { RedisKVAdapter } from '../../../packages/kv-redis/src/index.js';

vi.mock('frogbot/kv', async () => ({
  ...(await import('../../../packages/frogbot/src/kv/types.js')),
  ...(await import('../../../packages/frogbot/src/kv/validateTTL.js')),
}));

function nextMessage(): { handler: (message: string) => void; message: Promise<string> } {
  let handler = (_message: string) => {};

  const message = new Promise<string>((resolve) => {
    handler = resolve;
  });

  return { handler, message };
}

describe.skipIf(!process.env.REDIS_TEST_URL)('Redis pub/sub', () => {
  const keyPrefix = `frogbot-kv-pubsub:${randomUUID()}:`;
  let first: RedisKVAdapter;
  let second: RedisKVAdapter;

  beforeAll(() => {
    first = new RedisKVAdapter(keyPrefix, process.env.REDIS_TEST_URL!);
    second = new RedisKVAdapter(keyPrefix, process.env.REDIS_TEST_URL!);
  });

  afterAll(() => {
    first.redisClient.disconnect();
    second.redisClient.disconnect();
  });

  it('carries a message from one adapter to another on the same prefix', async () => {
    const received = nextMessage();
    const unsubscribe = await second.subscribe('changes', received.handler);

    await first.publish('changes', 'hello');

    expect(await received.message).toBe('hello');

    await unsubscribe();
  });

  it('keeps prefixes apart', async () => {
    const other = new RedisKVAdapter(`${keyPrefix}other:`, process.env.REDIS_TEST_URL!);
    const handler = vi.fn();
    const received = nextMessage();
    const unsubscribeOther = await other.subscribe('changes', handler);
    const unsubscribe = await second.subscribe('changes', received.handler);

    await first.publish('changes', 'mine');

    expect(await received.message).toBe('mine');
    expect(handler).not.toHaveBeenCalled();

    await Promise.all([unsubscribe(), unsubscribeOther()]);
    other.redisClient.disconnect();
  });

  it('closes its subscriber connection after the last unsubscribe', async () => {
    const unsubscribeA = await second.subscribe('a', () => {});
    const unsubscribeB = await second.subscribe('b', () => {});
    const clients = async () => String(await first.redisClient.call('CLIENT', 'LIST')).split('\n');
    const before = (await clients()).length;

    await unsubscribeA();

    expect((await clients()).length).toBe(before);

    await unsubscribeB();
    await vi.waitFor(async () => expect((await clients()).length).toBe(before - 1));
  });

  it('subscribes again after a subscribe failed', async () => {
    const adapter = new RedisKVAdapter(keyPrefix, process.env.REDIS_TEST_URL!);
    const duplicate = adapter.redisClient.duplicate.bind(adapter.redisClient);
    let failed = false;

    vi.spyOn(adapter.redisClient, 'duplicate').mockImplementation((...args) => {
      const client = duplicate(...args);
      const subscribe = client.subscribe.bind(client);

      client.subscribe = ((...channels: never[]) => {
        if (failed) return subscribe(...channels);

        failed = true;

        return Promise.reject(new Error('Connection is closed.'));
      }) as typeof client.subscribe;

      return client;
    });

    await expect(adapter.subscribe('retry', () => {})).rejects.toThrow('Connection is closed.');

    const received = nextMessage();
    const unsubscribe = await adapter.subscribe('retry', received.handler);

    await first.publish('retry', 'again');

    expect(await received.message).toBe('again');

    await unsubscribe();
    adapter.redisClient.disconnect();
  });
});

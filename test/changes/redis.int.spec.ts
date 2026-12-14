import { randomUUID } from 'node:crypto';

import { type RedisKVAdapter, redisKVAdapter } from '@frogbotai/kv-redis';
import { createPayloadRequest } from 'payload';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { isServiceReachable } from '../__helpers/shared/storage/storageServices';
import { createKVRuntimeHarness, type KVRuntime } from '../kv/runtime.js';
import { type ChangeStream, openChangeStream } from './stream.js';

const redisService = { name: 'Redis', host: 'localhost', port: 6379 };
const credentials = { email: 'changes@frogbot.local', password: 'changes-password' };

describe('record changes across instances [Redis]', () => {
  const keyPrefix = `frogbot-changes:${randomUUID()}:`;
  const harness = createKVRuntimeHarness({
    kv: () => redisKVAdapter({ redisURL: 'redis://localhost:6379', keyPrefix }),
  });

  let first: KVRuntime;
  let second: KVRuntime;
  let reachable = false;
  let stream: ChangeStream | undefined;

  beforeAll(async () => {
    reachable = await isServiceReachable(redisService);

    if (!reachable) {
      if (process.env.CI === 'true') throw new Error('Redis is required in CI.');

      return;
    }

    first = await harness.boot();
    second = await harness.boot();
  });

  beforeEach((ctx) => {
    if (!reachable) ctx.skip();
  });

  afterEach(async () => {
    stream?.close();
    stream = undefined;

    if (!reachable) return;

    await first.payload.delete({ collection: 'users', where: {}, overrideAccess: true });
  });

  afterAll(async () => {
    await harness.close();
  });

  async function subscribeOnSecond() {
    const user = await first.payload.create({
      collection: 'users',
      data: credentials,
      overrideAccess: true,
    });

    const { token } = await first.payload.login({ collection: 'users', data: credentials });
    const endpoint = second.payload.config.endpoints.find(
      ({ path }) => path === '/frogbot/changes',
    );

    const req = await createPayloadRequest({
      payload: second.payload,
      req: { headers: new Headers({ Authorization: `JWT ${String(token)}` }) },
      user: { ...user, collection: 'users' },
    });

    stream = await openChangeStream({
      fetcher: async () => endpoint!.handler(req),
      url: 'http://localhost/api/frogbot/changes',
    });

    return user;
  }

  it('sends a change made on one instance to a subscriber on another', async () => {
    const user = await subscribeOnSecond();

    await first.payload.update({
      collection: 'users',
      id: user.id,
      data: {},
      overrideAccess: true,
    });

    expect(await stream!.next()).toEqual([
      expect.objectContaining({ collection: 'users', id: user.id, operation: 'update' }),
    ]);
  });

  it('skips a malformed message and keeps delivering', async () => {
    const user = await subscribeOnSecond();
    const kv = first.payload.kv as RedisKVAdapter;
    const channel = `${keyPrefix}frogbot:changes`;

    await kv.redisClient.publish(channel, 'not json');
    await kv.redisClient.publish(channel, JSON.stringify({ changes: [{}], instance: 'other' }));

    await first.payload.update({
      collection: 'users',
      id: user.id,
      data: {},
      overrideAccess: true,
    });

    expect(await stream!.next()).toEqual([
      expect.objectContaining({ collection: 'users', id: user.id, operation: 'update' }),
    ]);
  });
});

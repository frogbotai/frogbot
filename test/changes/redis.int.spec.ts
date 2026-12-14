import { randomUUID } from 'node:crypto';

import { redisKVAdapter } from '@frogbotai/kv-redis';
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

  afterEach(() => {
    stream?.close();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('sends a change made on one instance to a subscriber on another', async () => {
    const user = await first.payload.create({
      collection: 'users',
      data: credentials,
      overrideAccess: true,
    });

    const endpoint = second.payload.config.endpoints.find(
      ({ path }) => path === '/frogbot/changes',
    );

    const req = await createPayloadRequest({
      payload: second.payload,
      user: { ...user, collection: 'users' },
    });

    stream = await openChangeStream({
      fetcher: async () => endpoint!.handler(req),
      url: 'http://localhost/api/frogbot/changes',
    });

    await first.payload.update({
      collection: 'users',
      id: user.id,
      data: {},
      overrideAccess: true,
    });

    expect(await stream.next()).toEqual([
      expect.objectContaining({ collection: 'users', id: user.id, operation: 'update' }),
    ]);
  });
});

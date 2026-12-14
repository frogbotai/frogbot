import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import {
  otherCredentials,
  ownedSlug,
  ownerCredentials,
  secretsSlug,
  tasksSlug,
  usersSlug,
} from './shared.js';
import { type ChangeStream, openChangeStream } from './stream.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

let booted: BootedFrogBot;
let ownerID: number | string;
let ownerToken: string;
let otherToken: string;
const streams: ChangeStream[] = [];

async function signIn(credentials: { email: string; password: string }) {
  const response = await booted.restClient.post<{ token: string }>(
    `/api/${usersSlug}/login`,
    credentials,
  );

  return response.body.token;
}

async function subscribe({ query = '', token = ownerToken } = {}) {
  const stream = await openChangeStream({
    token,
    url: `${booted.baseUrl}/api/frogbot/changes${query}`,
  });

  streams.push(stream);

  return stream;
}

async function createTask(title: string) {
  return booted.payload.create({ collection: tasksSlug, data: { title } });
}

describe('record changes', () => {
  beforeAll(async () => {
    booted = await bootFrogBot(dirname);

    const owner = await booted.payload.create({ collection: usersSlug, data: ownerCredentials });

    await booted.payload.create({ collection: usersSlug, data: otherCredentials });

    ownerID = owner.id;
    ownerToken = await signIn(ownerCredentials);
    otherToken = await signIn(otherCredentials);
  });

  afterEach(async () => {
    for (const stream of streams.splice(0)) stream.close();

    for (const collection of [tasksSlug, secretsSlug, ownedSlug]) {
      await booted.payload.delete({ collection, where: { id: { exists: true } } });
    }
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  it('refuses an anonymous subscriber', async () => {
    const stream = await subscribe({ token: '' });

    expect(stream.status).toBe(401);
  });

  it('refuses an empty collections list', async () => {
    const stream = await subscribe({ query: '?collections=' });

    expect(stream.status).toBe(400);
  });

  it('refuses a collection that publishes nothing', async () => {
    const internal = await subscribe({ query: '?collections=tasks,payload-preferences' });
    const missing = await subscribe({ query: '?collections=nope' });

    expect([internal.status, missing.status]).toEqual([400, 400]);
  });

  it('sends a local API update to a subscriber', async () => {
    const task = await createTask('First');
    const stream = await subscribe();

    const updated = await booted.payload.update({
      collection: tasksSlug,
      id: task.id,
      data: { stage: 'done' },
    });

    expect(await stream.next()).toEqual([
      { collection: tasksSlug, id: task.id, operation: 'update', updatedAt: updated.updatedAt },
    ]);
  });

  it('sends creates, REST updates and deletes in order', async () => {
    const stream = await subscribe({ query: '?collections=tasks' });
    const task = await createTask('Second');

    await booted.restClient.patch(
      `/api/${tasksSlug}/${task.id}`,
      { stage: 'doing' },
      { headers: { Authorization: `JWT ${ownerToken}` } },
    );

    await booted.payload.delete({ collection: tasksSlug, id: task.id });

    const operations = [await stream.next(), await stream.next(), await stream.next()].map(
      ([change]) => [change.id, change.operation],
    );

    expect(operations).toEqual([
      [task.id, 'create'],
      [task.id, 'update'],
      [task.id, 'delete'],
    ]);
  });

  it('sends nothing for a rolled-back transaction', async () => {
    const existing = await createTask('Existing');
    const stream = await subscribe();
    const transactionID = await booted.payload.db.beginTransaction();

    expect(transactionID).not.toBeNull();

    await booted.payload.create({
      collection: tasksSlug,
      data: { title: 'Rolled back' },
      req: { transactionID: transactionID! },
    });

    await booted.payload.db.rollbackTransaction(transactionID!);

    await booted.payload.update({
      collection: tasksSlug,
      id: existing.id,
      data: { stage: 'done' },
    });

    expect((await stream.next()).map(({ id, operation }) => [id, operation])).toEqual([
      [existing.id, 'update'],
    ]);
  });

  it('sends ten changes in one transaction as one message', async () => {
    const stream = await subscribe();
    const transactionID = await booted.payload.db.beginTransaction();

    expect(transactionID).not.toBeNull();

    const created = [];

    for (let index = 0; index < 10; index++) {
      created.push(
        await booted.payload.create({
          collection: tasksSlug,
          data: { title: `Batch ${index}` },
          req: { transactionID: transactionID! },
        }),
      );
    }

    await booted.payload.db.commitTransaction(transactionID!);

    expect((await stream.next()).map(({ id }) => id)).toEqual(created.map(({ id }) => id));
  });

  it('sends nothing from a collection the subscriber may not read', async () => {
    const stream = await subscribe();

    await booted.payload.create({ collection: secretsSlug, data: { title: 'Hidden' } });

    await createTask('Sentinel');

    expect((await stream.next()).map(({ collection }) => collection)).toEqual([tasksSlug]);
  });

  it('checks a read query as each subscriber', async () => {
    const owner = await subscribe({ query: `?collections=${ownedSlug}` });
    const other = await subscribe({
      query: `?collections=${ownedSlug},${tasksSlug}`,
      token: otherToken,
    });

    const owned = await booted.payload.create({
      collection: ownedSlug,
      data: { owner: ownerID, title: 'Mine' },
    });

    const sentinel = await createTask('Sentinel');

    expect((await owner.next()).map(({ id }) => id)).toEqual([owned.id]);
    expect((await other.next()).map(({ id }) => id)).toEqual([sentinel.id]);
  });

  it('sends a delete to every subscriber whose read is not false', async () => {
    const owned = await booted.payload.create({
      collection: ownedSlug,
      data: { owner: ownerID, title: 'Mine' },
    });

    const other = await subscribe({ query: `?collections=${ownedSlug}`, token: otherToken });

    await booted.payload.delete({ collection: ownedSlug, id: owned.id });

    expect(await other.next()).toEqual([
      expect.objectContaining({ id: owned.id, operation: 'delete' }),
    ]);
  });

  it('stops sending to a user who was deleted', async () => {
    const credentials = { email: 'leaving@frogbot.local', password: 'leaving-password' };
    const leaving = await booted.payload.create({ collection: usersSlug, data: credentials });
    const stream = await subscribe({ token: await signIn(credentials) });

    await booted.payload.delete({ collection: usersSlug, id: leaving.id });
    await createTask('After leaving');

    await stream.ended;

    await expect(stream.next(100)).rejects.toThrow();
  });
});

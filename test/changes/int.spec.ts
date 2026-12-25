import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import {
  hookLoginEmail,
  otherCredentials,
  ownedSlug,
  ownerCredentials,
  secretsSlug,
  sessionsOnlySlug,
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

async function subscribe({
  headers,
  query = '',
  token = ownerToken,
}: { headers?: Record<string, string>; query?: string; token?: string } = {}) {
  const stream = await openChangeStream({
    headers,
    token,
    url: `${booted.baseUrl}/api/frogbot/changes${query}`,
  });

  streams.push(stream);

  return stream;
}

async function mintKey(token: string) {
  const response = await fetch(`${booted.baseUrl}/api/api-keys/mint`, {
    body: JSON.stringify({ name: 'Stream key' }),
    headers: { Authorization: `JWT ${token}`, 'Content-Type': 'application/json' },
    method: 'POST',
  });

  expect(response.status).toBe(201);

  return (await response.json()) as { id: number | string; token: string };
}

function refs(changes: { collection: string; id: number | string }[]) {
  return changes.map(({ collection, id }) => `${collection}:${String(id)}`);
}

async function createTask(title: string) {
  return booted.payload.create({ collection: tasksSlug, data: { title } });
}

describe('record changes', () => {
  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    const owner = await booted.payload.create({ collection: usersSlug, data: ownerCredentials });

    await booted.payload.create({ collection: usersSlug, data: otherCredentials });

    ownerID = owner.id;
    ownerToken = await signIn(ownerCredentials);
    otherToken = await signIn(otherCredentials);
  });

  afterEach(() => {
    for (const stream of streams.splice(0)) stream.close();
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

    const operations: [number | string, string][] = [];

    while (operations.length < 3) {
      for (const { id, operation } of await stream.next()) operations.push([id, operation]);
    }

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

  it("checks read access as the key, not as the same user's session", async () => {
    const key = await mintKey(ownerToken);
    const query = `?collections=${sessionsOnlySlug},${tasksSlug}`;
    const session = await subscribe({ query });
    const byKey = await subscribe({ headers: { 'x-api-key': key.token }, query });

    const secret = await booted.payload.create({
      collection: sessionsOnlySlug,
      data: { title: 'Session only' },
    });

    const sentinel = await createTask('Sentinel');

    expect(refs(await session.next())).toEqual([`${sessionsOnlySlug}:${String(secret.id)}`]);
    expect(refs(await byKey.next())).toEqual([`${tasksSlug}:${String(sentinel.id)}`]);
  });

  it("checks read access as the session when the same user's key stream came first", async () => {
    const key = await mintKey(ownerToken);
    const query = `?collections=${sessionsOnlySlug}`;

    await subscribe({ headers: { 'x-api-key': key.token }, query });

    const session = await subscribe({ query });

    const secret = await booted.payload.create({
      collection: sessionsOnlySlug,
      data: { title: 'Session only' },
    });

    expect(refs(await session.next(2_000))).toEqual([`${sessionsOnlySlug}:${String(secret.id)}`]);
  });

  it('stops sending to a stream whose session was logged out', async () => {
    const stream = await subscribe({ query: `?collections=${tasksSlug}`, token: otherToken });

    const logout = await fetch(`${booted.baseUrl}/api/${usersSlug}/logout`, {
      headers: { Authorization: `JWT ${otherToken}` },
      method: 'POST',
    });

    expect(logout.status).toBe(200);

    await createTask('After logout');
    await stream.ended;

    await expect(stream.next(100)).rejects.toThrow('No change message arrived.');
  });

  it('stops sending to a stream whose API key was revoked', async () => {
    const key = await mintKey(ownerToken);
    const stream = await subscribe({
      headers: { 'x-api-key': key.token },
      query: `?collections=${tasksSlug}`,
    });

    const revoke = await fetch(`${booted.baseUrl}/api/api-keys/${String(key.id)}/revoke`, {
      headers: { Authorization: `JWT ${ownerToken}` },
      method: 'POST',
    });

    expect(revoke.status).toBe(200);

    await createTask('After revoke');
    await stream.ended;

    await expect(stream.next(100)).rejects.toThrow('No change message arrived.');
  });

  it('publishes a record an afterLogin hook creates', async () => {
    const credentials = { email: hookLoginEmail, password: 'hook-password' };

    await booted.payload.create({ collection: usersSlug, data: credentials });

    const stream = await subscribe({ query: `?collections=${tasksSlug}` });

    await signIn(credentials);

    const created = await booted.payload.find({
      collection: tasksSlug,
      where: { title: { equals: 'From login' } },
    });

    expect(created.totalDocs).toBe(1);
    expect((await stream.next(2_000)).map(({ id }) => id)).toEqual([created.docs[0].id]);
  });
});

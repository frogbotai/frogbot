import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { CollectionSlug, FrogBotInstance } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const password = 'frogbot-test';

type Doc = { id: number | string; [key: string]: unknown };

type User = Doc & { collection: 'users'; email: string; roles: string[] };

describe('gateway template roles and keys', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'template-gateway-roles');
    frogbot = booted.frogbot;
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(frogbot, 'empty');
  });

  function as(user: User) {
    const options = { user, overrideAccess: false };

    return {
      create: (collection: CollectionSlug, data: Record<string, unknown>) =>
        (frogbot.create as (args: object) => Promise<Doc>)({ collection, data, ...options }),
      update: (collection: CollectionSlug, id: Doc['id'], data: Record<string, unknown>) =>
        (frogbot.update as (args: object) => Promise<Doc>)({ collection, id, data, ...options }),
      delete: (collection: CollectionSlug, id: Doc['id']) =>
        (frogbot.delete as (args: object) => Promise<Doc>)({ collection, id, ...options }),
      find: async (collection: CollectionSlug) =>
        (
          await (frogbot.find as (args: object) => Promise<{ docs: Doc[] }>)({
            collection,
            depth: 0,
            ...options,
          })
        ).docs,
    };
  }

  async function signIn(user: User): Promise<HeadersInit> {
    const { body, status } = await booted.restClient.post<{ token: string }>('/api/users/login', {
      email: user.email,
      password,
    });

    expect(status).toBe(200);

    return { authorization: `JWT ${body.token}` };
  }

  async function mint(user: User, name: string) {
    const { body, status } = await booted.restClient.post<{ id: Doc['id']; token: string }>(
      '/api/api-keys/mint',
      { name },
      { headers: await signIn(user) },
    );

    expect(status).toBe(201);

    return body;
  }

  async function team() {
    const { body, status } = await booted.restClient.post<{ user?: User }>(
      '/api/users/first-register',
      { email: 'admin@example.com', password },
    );

    expect(status).toBe(200);

    const admin = { ...body.user!, collection: 'users' as const };
    const add = async (email: string) =>
      ({
        ...(await as(admin).create('users', { email, password })),
        collection: 'users',
      }) as User;

    return { admin, ana: await add('ana@example.com'), ben: await add('ben@example.com') };
  }

  it('makes the first person an admin and the people they add users', async () => {
    const { admin, ana } = await team();

    expect(admin.roles).toEqual(['admin']);
    expect(ana.roles).toEqual(['user']);
  });

  it('lets only admins add, remove and re-role people', async () => {
    const { admin, ana, ben } = await team();

    await expect(
      as(ana).create('users', { email: 'cleo@example.com', password }),
    ).rejects.toThrow();
    await expect(as(ana).delete('users', ben.id)).rejects.toThrow();

    const promoted = await as(admin).update('users', ana.id, { roles: ['admin'] });

    expect(promoted.roles).toEqual(['admin']);
    await expect(as(admin).delete('users', ben.id)).resolves.toMatchObject({ id: ben.id });
  });

  it('lets a user edit their own name but not their role, models or budget', async () => {
    const { ana, ben } = await team();

    const renamed = await as(ana).update('users', ana.id, {
      name: 'Ana',
      roles: ['admin'],
      models: ['openai/gpt-5.4-mini'],
      monthlyBudget: 1000,
    });

    expect(renamed).toMatchObject({ name: 'Ana', roles: ['user'] });
    expect(renamed.models ?? []).toEqual([]);
    expect(renamed.monthlyBudget ?? null).toBeNull();
    await expect(as(ana).update('users', ben.id, { name: 'Ben' })).rejects.toThrow();
  });

  it('shows a user only their own account, and an admin everyone', async () => {
    const { admin, ana } = await team();

    expect((await as(ana).find('users')).map(({ id }) => id)).toEqual([ana.id]);
    expect(await as(admin).find('users')).toHaveLength(3);
  });

  it('shows a user only their own keys, and an admin every key', async () => {
    const { admin, ana, ben } = await team();
    const anaKey = await mint(ana, 'laptop');

    await mint(ben, 'ci');

    expect((await as(ana).find('api-keys')).map(({ id }) => id)).toEqual([anaKey.id]);
    expect(await as(admin).find('api-keys')).toHaveLength(2);
  });

  it('lets an admin revoke anyone’s key, and a user only their own', async () => {
    const { admin, ana, ben } = await team();
    const anaKey = await mint(ana, 'laptop');
    const revoke = async (user: User) =>
      (
        await booted.restClient.post(`/api/api-keys/${anaKey.id}/revoke`, undefined, {
          headers: await signIn(user),
        })
      ).status;

    expect(await revoke(ben)).toBe(404);
    expect(await revoke(admin)).toBe(200);

    const models = await booted.restClient.get('/api/v1/models', {
      headers: { authorization: `Bearer ${anaKey.token}` },
    });

    expect(models.status).toBe(401);
  });

  it('lets only a key’s owner rotate it, so an admin revokes instead', async () => {
    const { admin, ana } = await team();
    const anaKey = await mint(ana, 'laptop');
    const rotate = async (user: User) =>
      (
        await booted.restClient.post(`/api/api-keys/${anaKey.id}/rotate`, undefined, {
          headers: await signIn(user),
        })
      ).status;

    expect(await rotate(admin)).toBe(403);

    const stillWorks = await booted.restClient.get('/api/v1/models', {
      headers: { authorization: `Bearer ${anaKey.token}` },
    });

    expect(stillWorks.status).toBe(200);
    expect(await rotate(ana)).toBe(201);
  });

  it('signs a key in to the gateway as its owner, inside the models an admin allows', async () => {
    const { admin, ana } = await team();
    const { token } = await mint(ana, 'laptop');
    const listed = async () => {
      const { body, status } = await booted.restClient.get<{ data: { id: string }[] }>(
        '/api/v1/models',
        { headers: { authorization: `Bearer ${token}` } },
      );

      expect(status).toBe(200);

      return body.data.map(({ id }) => id);
    };

    expect((await listed()).length).toBeGreaterThan(1);

    await as(admin).update('users', ana.id, { models: ['openai/gpt-5.4-mini'] });

    expect(await listed()).toEqual(['openai/gpt-5.4-mini']);
  });

  it('shows a user only their own usage, and an admin all of it', async () => {
    const { admin, ana, ben } = await team();

    for (const user of [ana, ben]) {
      await frogbot.create({
        collection: 'usage-logs',
        data: {
          user: user.id,
          requestId: `request-${user.id}`,
          model: 'openai/gpt-5.4-mini',
          operation: 'chat.completions',
          inputTokens: 1,
          outputTokens: 1,
          totalTokens: 2,
          costUSD: 0,
          requestedAt: new Date().toISOString(),
        },
        overrideAccess: true,
      } as never);
    }

    expect(await as(ana).find('usage-logs')).toHaveLength(1);
    expect(await as(admin).find('usage-logs')).toHaveLength(2);

    const report = async (user: User) =>
      booted.restClient.get<{ rows: { key: unknown }[] }>(
        `/api/usage/report?groupBy=user&from=2026-01-01&to=${new Date(Date.now() + 86_400_000).toISOString()}`,
        {
          headers: await signIn(user),
        },
      );

    const own = await report(ana);
    const all = await report(admin);

    expect(own.status).toBe(200);
    expect(own.body.rows).toHaveLength(1);
    expect(all.body.rows).toHaveLength(2);
  });

  it('lets a key do what its owner can, except change a password or email', async () => {
    const { admin, ana } = await team();
    const anaKey = await mint(ana, 'capped');
    const adminKey = await mint(admin, 'ops');
    const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

    const newPassword = await booted.restClient.patch(
      `/api/users/${ana.id}`,
      { password: 'stolen-password' },
      bearer(anaKey.token),
    );

    const login = await booted.restClient.post('/api/users/login', {
      email: ana.email,
      password: 'stolen-password',
    });

    const email = await booted.restClient.patch(
      `/api/users/${ana.id}`,
      { email: 'thief@example.com' },
      bearer(anaKey.token),
    );

    const renamed = await booted.restClient.patch(
      `/api/users/${ana.id}`,
      { name: 'Ana', email: ' ANA@example.com ' },
      bearer(anaKey.token),
    );

    const added = await booted.restClient.post(
      '/api/users',
      { email: 'cleo@example.com', password },
      bearer(adminKey.token),
    );

    const promoted = await booted.restClient.patch<{ doc: User }>(
      `/api/users/${ana.id}`,
      { roles: ['admin'] },
      bearer(adminKey.token),
    );

    expect({
      password: newPassword.status,
      login: login.status,
      email: email.status,
      renamed: renamed.status,
      added: added.status,
      promoted: promoted.status,
      roles: promoted.body.doc?.roles,
    }).toEqual({
      password: 403,
      login: 401,
      email: 403,
      renamed: 200,
      added: 201,
      promoted: 200,
      roles: ['admin'],
    });
  });

  it('refuses a model the admin did not allow on a percent-encoded route too', async () => {
    const { admin, ana } = await team();

    await as(admin).update('users', ana.id, { models: ['openai/gpt-5.4-mini'] });

    const { token } = await mint(ana, 'laptop');
    const send = (route: string) =>
      booted.restClient.post(
        route,
        { model: 'openai/gpt-5.5', messages: [{ role: 'user', content: 'Hi' }] },
        { headers: { authorization: `Bearer ${token}` } },
      );

    expect((await send('/api/v1/chat/completions')).status).toBe(403);
    expect((await send('/api/v1/chat/completion%73')).status).toBe(403);
    expect((await send('/api/v1/chat/completion%zz')).status).toBe(404);
  });

  it('emails each person an admin adds a link that sets their password', async () => {
    const send = vi.spyOn(frogbot.email, 'sendEmail');
    const { ana } = await team();
    const invite = send.mock.calls.find(([message]) => message?.to === ana.email)?.[0];
    const token = String(invite?.text).match(/\/reset\/(\w+)/)?.[1];

    send.mockRestore();

    expect(invite?.subject).toBe('admin@example.com added you to the AI gateway');

    const reset = await booted.restClient.post('/api/users/reset-password', {
      token,
      password: 'chosen-by-ana',
    });

    expect(reset.status).toBe(200);
  });

  it('keeps an admin when a bulk edit or delete targets every admin', async () => {
    const { admin, ana } = await team();
    const headers = { headers: await signIn(admin) };
    const admins = async () =>
      (
        await frogbot.count({
          collection: 'users',
          overrideAccess: true,
          where: { roles: { equals: 'admin' } },
        })
      ).totalDocs;

    await as(admin).update('users', ana.id, { roles: ['admin'] });

    const demoted = await booted.restClient.patch(
      '/api/users?where[roles][equals]=admin',
      { roles: ['user'] },
      headers,
    );

    expect(demoted.status).toBe(400);
    expect(await admins()).toBe(2);

    const deleted = await booted.restClient.delete(
      '/api/users?where[roles][equals]=admin',
      headers,
    );

    expect(deleted.status).toBe(400);
    expect(await admins()).toBe(2);
  });

  it('keeps at least one admin', async () => {
    const { admin, ana } = await team();
    const only = "This is the app's only admin. Make someone else an admin first.";

    await expect(as(admin).update('users', admin.id, { roles: ['user'] })).rejects.toThrow(only);
    await expect(as(admin).delete('users', admin.id)).rejects.toThrow(only);

    await as(admin).update('users', ana.id, { roles: ['admin'] });

    await expect(as(admin).update('users', admin.id, { roles: ['user'] })).resolves.toMatchObject({
      roles: ['user'],
    });
  });
});

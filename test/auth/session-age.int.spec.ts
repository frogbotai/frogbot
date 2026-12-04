import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GRAPHQL_POST } from '@frogbotai/next/routes';
import type { User } from 'payload';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { buildTestConfig } from '../__helpers/shared/buildTestConfig.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import config from './config.js';
import {
  cappedSlug,
  coordinatedSlug,
  testUserEmail,
  testUserPassword,
  usersSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type RefreshBody = { exp?: number; refreshedToken?: string };

const claims = (token: string) =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as {
    exp: number;
    sid: string;
  };

describe('auth.maxSessionAge', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'auth-session-age');
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  async function signIn(collection: string) {
    const created = await booted.restClient.post<{ doc: { id: string | number } }>(
      `/api/${collection}`,
      { email: testUserEmail, password: testUserPassword },
    );

    const login = await booted.restClient.post<{ token: string }>(`/api/${collection}/login`, {
      email: testUserEmail,
      password: testUserPassword,
    });

    return { id: created.body.doc.id, token: login.body.token };
  }

  const readSessions = async (collection: string, id: string | number) =>
    (await booted.payload.db.findOne<User>({ collection, where: { id: { equals: id } } }))
      ?.sessions ?? [];

  async function backdate(collection: string, id: string | number, seconds: number) {
    const createdAt = new Date(Date.now() - seconds * 1000);
    const sessions = (await readSessions(collection, id)).map((session) => ({
      ...session,
      createdAt,
    }));

    await booted.payload.db.updateOne({
      id,
      collection,
      data: { sessions, updatedAt: null },
      returning: false,
    });

    return createdAt;
  }

  const refresh = (collection: string, token: string) =>
    booted.restClient.post<RefreshBody>(`/api/${collection}/refresh-token`, undefined, {
      headers: { Authorization: `JWT ${token}` },
    });

  describe.each([cappedSlug, coordinatedSlug])('REST refresh on %s', (slug) => {
    it('holds a refresh before the cap and clamps the token and session to it', async () => {
      const { id, token } = await signIn(slug);
      const cap = (await backdate(slug, id, 30)).getTime() + 60_000;

      const res = await refresh(slug, token);

      expect(res.status).toBe(200);
      expect(res.body.exp! * 1000).toBeLessThanOrEqual(cap);
      expect(res.body.exp! * 1000).toBeGreaterThan(Date.now());
      expect(claims(res.body.refreshedToken!).exp).toBe(res.body.exp);

      const [session] = await readSessions(slug, id);

      expect(new Date(session.expiresAt).getTime()).toBeLessThanOrEqual(cap);
    });

    it('refuses a refresh past the cap with 401 and removes the session', async () => {
      const { id, token } = await signIn(slug);
      await backdate(slug, id, 61);

      const res = await refresh(slug, token);

      expect(res.status).toBe(401);
      expect(await readSessions(slug, id)).toEqual([]);

      const me = await booted.restClient.get<{ user: unknown }>(`/api/${slug}/me`, {
        headers: { Authorization: `JWT ${token}` },
      });

      expect(me.body.user).toBeNull();
    });
  });

  it('refuses a GraphQL refresh past the cap and removes the session', async () => {
    const { id, token } = await signIn(cappedSlug);
    await backdate(cappedSlug, id, 61);

    const response = await GRAPHQL_POST(config)(
      new Request(`${booted.baseUrl}/api/graphql`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `JWT ${token}` },
        body: JSON.stringify({ query: 'mutation { refreshTokenCapped { refreshedToken } }' }),
      }),
    );

    const body = (await response.json()) as {
      data?: { refreshTokenCapped: unknown };
      errors?: { extensions?: { statusCode?: number } }[];
    };

    expect(body.data?.refreshTokenCapped ?? null).toBeNull();
    expect(body.errors?.[0]?.extensions?.statusCode).toBe(401);
    expect(await readSessions(cappedSlug, id)).toEqual([]);
  });

  it('leaves a collection without maxSessionAge unchanged', async () => {
    const { id, token } = await signIn(usersSlug);
    await backdate(usersSlug, id, 86_400);

    const before = Math.floor(Date.now() / 1000);
    const res = await refresh(usersSlug, token);

    expect(res.status).toBe(200);
    expect(res.body.exp).toBeGreaterThanOrEqual(before + 7200);
    expect(await readSessions(usersSlug, id)).toHaveLength(1);
  });

  it.each([
    [{ maxSessionAge: 60, useSessions: false }, 'needs sessions'],
    [{ maxSessionAge: 0 }, 'positive whole number'],
    [{ maxSessionAge: 1.5 }, 'positive whole number'],
    [{ maxSessionAge: 60 }, 'at least tokenExpiration'],
  ])('refuses %j at startup', async (auth, message) => {
    await expect(
      buildTestConfig({ collections: [{ slug: 'invalid', auth, fields: [] }] }),
    ).rejects.toThrow(message);
  });
});

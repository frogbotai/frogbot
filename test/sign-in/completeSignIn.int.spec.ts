import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import {
  buildConfig,
  type CollectionBeforeSignInHook,
  completeSignIn,
  definePlugin,
  enableSignIn,
} from 'frogbot';
import { FrogBot } from 'frogbot/test';
import type { TypeWithID } from 'payload';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { getTestDatabaseAdapter } from '../__helpers/shared/db/getTestDatabaseAdapter.js';

type Vouched = { email: string; returnTo?: string; refuse?: boolean; hold?: boolean };

const baseURL = 'http://app.test';

describe(`completeSignIn [${process.env.FROGBOT_DATABASE || 'sqlite'}]`, () => {
  let frogbot: Awaited<ReturnType<FrogBot['init']>>;
  let databaseDir: string;
  let hookCalls: Parameters<CollectionBeforeSignInHook>[0][] = [];
  let verified: TypeWithID[] = [];
  let loginContexts: unknown[] = [];
  let holding = () => {};

  let held = Promise.resolve();

  const request = (path: string, init: RequestInit = {}) =>
    frogbot.handleRequest(new Request(new URL(path, baseURL), { ...init, redirect: 'manual' }));

  const vouch = (collection: string, body: Vouched) =>
    request(`/api/${collection}/vouched`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  const sessionCookie = (response: Response) =>
    response.headers
      .getSetCookie()
      .find((value) => value.startsWith('frogbot-token='))
      ?.split(';')[0];

  const users = async (collection: string, email: string) =>
    (
      await frogbot.find({
        collection,
        where: { email: { equals: email } },
        overrideAccess: true,
      })
    ).docs;

  const vouchedMethod = definePlugin({
    slug: 'vouched-method',
    plugin: ({ config }) => ({
      ...config,
      collections: config.collections.map((collection) => ({
        ...(collection.slug === 'guests' ? collection : enableSignIn(collection)),
        endpoints: [
          ...(collection.endpoints ?? []),
          {
            path: '/vouched',
            method: 'post' as const,
            handler: async (req) => {
              const body = (await req.json!()) as Vouched;

              return completeSignIn({
                req,
                collectionSlug: collection.slug,
                method: 'vouched',
                email: body.email,
                returnTo: body.returnTo ?? '/',
                headers: new Headers({ 'set-cookie': 'flow=; Path=/; Max-Age=0' }),
                verifyUser: async ({ user }) => {
                  verified.push(user);
                  if (body.hold) {
                    holding();
                    await held;
                  }

                  if (body.refuse) throw new Error('refused by the method');
                },
              });
            },
          },
        ],
      })),
    }),
  });

  const pauseLater = definePlugin({
    slug: 'pause-later',
    order: 10,
    plugin: ({ config }) => ({
      ...config,
      collections: config.collections.map((collection) =>
        collection.slug === 'users'
          ? {
              ...collection,
              hooks: {
                ...collection.hooks,
                beforeSignIn: [
                  ...(collection.hooks?.beforeSignIn ?? []),
                  (args) => {
                    hookCalls.push(args);
                    if (args.user.email.startsWith('throw')) throw new Error('refused by a hook');
                    if (args.user.email.startsWith('pause')) {
                      return Response.redirect(new URL('/two-step', baseURL), 303);
                    }
                  },
                ],
              },
            }
          : collection,
      ),
    }),
  });

  beforeAll(async () => {
    databaseDir = await mkdtemp(join(tmpdir(), 'frogbot-test-complete-sign-in-'));

    const config = await buildConfig({
      secret: 'complete-sign-in-test-secret',
      serverURL: baseURL,
      db: await getTestDatabaseAdapter({
        sqlite: sqliteAdapter({ client: { url: `file:${join(databaseDir, 'complete.db')}` } }),
      }),
      admin: { user: 'users', importMap: { autoGenerate: false } },
      typescript: { autoGenerate: false },
      collections: [
        {
          slug: 'users',
          access: { create: () => true },
          auth: true,
          fields: [],
          hooks: {
            beforeLogin: [
              ({ req }: { req: { context: { signIn?: unknown } } }) => {
                loginContexts.push(req.context.signIn);
              },
            ],
          },
        },
        { slug: 'guests', access: { create: () => true }, auth: true, fields: [] },
        {
          slug: 'members',
          access: {
            create: () => true,
            read: ({ req }: { req: { user?: unknown } }) => Boolean(req.user),
          },
          auth: { disableLocalStrategy: { enableFields: true } },
          fields: [],
        },
      ],
      plugins: [pauseLater(), vouchedMethod()],
    });

    frogbot = await new FrogBot().init({ config, disableOnInit: true });
  });

  afterAll(async () => {
    await frogbot?.destroy();
    if (databaseDir) await rm(databaseDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    hookCalls = [];
    verified = [];
    loginContexts = [];
  });

  it('creates the user, runs verifyUser, and finishes with a session and the method headers', async () => {
    const response = await vouch('users', { email: ' New@Example.com ', returnTo: '/admin' });

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('<meta http-equiv="refresh" content="0;url=/admin">');
    expect(sessionCookie(response)).toBeDefined();
    expect(response.headers.getSetCookie()).toContain('flow=; Path=/; Max-Age=0');
    expect(verified).toEqual([expect.objectContaining({ email: 'new@example.com' })]);
    expect(loginContexts).toEqual([{ method: 'vouched' }]);
    expect(await users('users', 'new@example.com')).toHaveLength(1);
  });

  it('runs a beforeSignIn hook a later plugin appended, after verifyUser, and adds the method headers to its answer', async () => {
    const response = await vouch('users', { email: 'pause@example.com', returnTo: '/admin/x' });

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`${baseURL}/two-step`);
    expect(response.headers.get('cache-control')).toBeNull();
    expect(response.headers.getSetCookie()).toEqual(['flow=; Path=/; Max-Age=0']);
    expect(verified).toHaveLength(1);
    expect(hookCalls).toEqual([
      expect.objectContaining({
        method: 'vouched',
        returnTo: '/admin/x',
        user: expect.objectContaining({ email: 'pause@example.com' }),
        collection: expect.objectContaining({ slug: 'users' }),
      }),
    ]);
    expect(loginContexts).toEqual([]);
  });

  it('issues no session when verifyUser throws, and runs no beforeSignIn hook', async () => {
    const response = await vouch('users', { email: 'refused@example.com', refuse: true });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(sessionCookie(response)).toBeUndefined();
    expect(hookCalls).toEqual([]);
    expect(loginContexts).toEqual([]);
  });

  it('leaves no new user behind when verifyUser refuses a first sign-in', async () => {
    const response = await vouch('users', { email: 'refused-new@example.com', refuse: true });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(sessionCookie(response)).toBeUndefined();
    expect(verified).toEqual([expect.objectContaining({ email: 'refused-new@example.com' })]);
    expect(await users('users', 'refused-new@example.com')).toEqual([]);
  });

  it('leaves no new user behind when a beforeSignIn hook throws on a first sign-in', async () => {
    const response = await vouch('users', { email: 'throw-new@example.com' });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(sessionCookie(response)).toBeUndefined();
    expect(hookCalls).toHaveLength(1);
    expect(await users('users', 'throw-new@example.com')).toEqual([]);
  });

  it('keeps an existing user when verifyUser refuses their sign-in', async () => {
    expect((await vouch('users', { email: 'kept@example.com' })).status).toBe(200);

    const response = await vouch('users', { email: 'kept@example.com', refuse: true });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(sessionCookie(response)).toBeUndefined();
    expect(await users('users', 'kept@example.com')).toHaveLength(1);
  });

  it('keeps a user that a concurrent sign-in signed into while another refused its creation', async () => {
    let release = () => {};

    const entered = new Promise<void>((resolve) => (holding = resolve));
    held = new Promise<void>((resolve) => (release = resolve));

    const refusing = vouch('users', { email: 'race@example.com', refuse: true, hold: true });
    await entered;
    const accepted = await vouch('users', { email: 'race@example.com' });
    release();
    const refused = await refusing;
    const cookie = sessionCookie(accepted);

    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(accepted.status).toBe(200);
    expect(await users('users', 'race@example.com')).toHaveLength(1);

    const me = await request('/api/users/me', { headers: { cookie: cookie!, origin: baseURL } });

    expect(((await me.json()) as { user?: { email?: string } }).user?.email).toBe(
      'race@example.com',
    );
  });

  it('refuses a returnTo on another origin before resolving or creating a user', async () => {
    const response = await vouch('users', {
      email: 'elsewhere@example.com',
      returnTo: 'https://evil.test/',
    });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(sessionCookie(response)).toBeUndefined();
    expect(verified).toEqual([]);
    expect(await users('users', 'elsewhere@example.com')).toEqual([]);
  });

  it('refuses an address that is not an email', async () => {
    const response = await vouch('users', { email: 'not-an-email' });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(verified).toEqual([]);
  });

  it('keeps a session on a collection without the local strategy, and refuses a password', async () => {
    const response = await vouch('members', { email: 'member@example.com' });
    const cookie = sessionCookie(response);

    expect(response.status).toBe(200);
    expect(cookie).toBeDefined();

    const me = await request('/api/members/me', { headers: { cookie: cookie!, origin: baseURL } });

    expect(me.status).toBe(200);
    expect(((await me.json()) as { user?: { email?: string } }).user?.email).toBe(
      'member@example.com',
    );

    const password = await request('/api/members/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'member@example.com', password: 'anything-at-all' }),
    });

    expect(password.status).toBeGreaterThanOrEqual(400);
    expect(sessionCookie(password)).toBeUndefined();
  });

  it('refuses a collection that enableSignIn did not mark, before touching a user', async () => {
    const response = await vouch('guests', { email: 'guest@example.com' });

    expect(response.status).toBe(500);
    expect(sessionCookie(response)).toBeUndefined();
    expect(verified).toEqual([]);
    expect(await users('guests', 'guest@example.com')).toEqual([]);
  });

  it('enableSignIn refuses a collection that cannot hold a sign-in identity', () => {
    expect(() => enableSignIn({ slug: 'plain', fields: [] })).toThrow(
      "Collection 'plain' signIn requires an auth collection.",
    );
    expect(() =>
      enableSignIn({ slug: 'bare', auth: { disableLocalStrategy: true }, fields: [] }),
    ).toThrow('requires disableLocalStrategy.enableFields');
    expect(() =>
      enableSignIn({
        slug: 'named',
        auth: { loginWithUsername: { allowEmailLogin: false } },
        fields: [],
      }),
    ).toThrow('allowEmailLogin cannot be false');
    expect(() =>
      enableSignIn({ slug: 'text', auth: true, fields: [{ name: 'email', type: 'text' }] }),
    ).toThrow('requires a unique, stored, non-localized email field');
  });

  it('checks the collection again after later plugins change it', async () => {
    const loosen = definePlugin({
      slug: 'loosen',
      order: 20,
      plugin: ({ config }) => ({
        ...config,
        collections: config.collections.map((collection) => ({
          ...collection,
          auth: { disableLocalStrategy: true },
        })),
      }),
    });

    await expect(
      buildConfig({
        secret: 'complete-sign-in-test-secret',
        db: sqliteAdapter({ client: { url: ':memory:' } }),
        collections: [{ slug: 'users', auth: true, fields: [] }],
        plugins: [vouchedMethod(), loosen()],
      }),
    ).rejects.toThrow('requires disableLocalStrategy.enableFields');
  });
});

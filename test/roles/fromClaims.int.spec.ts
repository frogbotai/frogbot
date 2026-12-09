import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { createOidc } from '@frogbotai/piece-oidc';
import { createOkta } from '@frogbotai/piece-okta';
import { allow, rolesPlugin, type RolesPluginOptions } from '@frogbotai/plugin-roles';
import {
  buildConfig,
  type CollectionConfig,
  completeSignIn,
  definePlugin,
  type SignInClaims,
} from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestDatabaseAdapter } from '../__helpers/shared/db/getTestDatabaseAdapter.js';

const baseURL = 'http://app.test';
const oauth = { clientId: 'id', clientSecret: 'secret' };
const password = 'correct horse battery staple';

type User = {
  id: number | string;
  email: string;
  roles?: string[];
  rolesSyncedBy?: string;
  nickname?: string;
};

const users = (): CollectionConfig => ({
  slug: 'users',
  access: { create: () => true, read: () => true, update: () => true },
  auth: {
    signIn: [
      createOkta({ issuer: 'https://acme.okta.com', oauth, claims: ['groups'] }),
      createOidc({
        issuer: 'https://accounts.example.com',
        oauth,
        slug: 'google',
        label: 'Google',
      }),
      createOidc({
        issuer: 'https://partner.example.com',
        oauth,
        slug: 'partner',
        label: 'Partner',
      }),
    ],
  },
  fields: [{ name: 'nickname', type: 'text' }],
});

const fromClaims: NonNullable<RolesPluginOptions['fromClaims']> = {
  okta: ({ claims }) => {
    if (claims.groups?.includes('broken')) return ['ghost'] as never[];
    if (claims.groups?.includes('throws')) throw new Error('mapping failed');
    if (claims.groups?.includes('nobody')) return [];
    if (claims.groups?.includes('twice')) return ['member', 'admin', 'member'];

    return claims.groups?.includes('app-admins') ? ['member', 'admin'] : ['member'];
  },
  partner: () => ['admin'],
};

const vouchedMethod = definePlugin({
  slug: 'vouched-method',
  plugin: ({ config }) => ({
    ...config,
    collections: config.collections.map((collection) => ({
      ...collection,
      endpoints: [
        ...(collection.endpoints ?? []),
        {
          path: '/vouched',
          method: 'post' as const,
          handler: async (req) => {
            const body = (await req.json!()) as {
              email: string;
              method: string;
              claims?: SignInClaims;
            };

            return completeSignIn({
              req,
              collectionSlug: collection.slug,
              method: body.method,
              email: body.email,
              claims: body.claims,
              returnTo: '/',
            });
          },
        },
      ],
    })),
  }),
});

const seenByLaterHook = new Map<string, unknown>();

const pauseAfter = definePlugin({
  slug: 'pause-after',
  order: 200,
  plugin: ({ config }) => ({
    ...config,
    collections: config.collections.map((collection) => ({
      ...collection,
      hooks: {
        ...collection.hooks,
        beforeSignIn: [
          ...(collection.hooks?.beforeSignIn ?? []),
          ({ user }) => {
            seenByLaterHook.set(String(user.email), user.roles);

            return String(user.email).startsWith('pause')
              ? Response.redirect(new URL('/two-step', baseURL), 303)
              : undefined;
          },
        ],
      },
    })),
  }),
});

describe(`rolesPlugin fromClaims [${process.env.FROGBOT_DATABASE || 'sqlite'}]`, () => {
  let frogbot: Awaited<ReturnType<FrogBot['init']>>;
  let databaseDir: string;

  const signIn = (method: string, email: string, claims?: SignInClaims) =>
    frogbot.handleRequest(
      new Request(new URL('/api/users/vouched', baseURL), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method, email, claims }),
        redirect: 'manual',
      }),
    );

  const find = async (email: string) =>
    (
      await frogbot.find({
        collection: 'users',
        where: { email: { equals: email } },
        overrideAccess: true,
        showHiddenFields: true,
      })
    ).docs[0] as User | undefined;

  const asAdmin = async () => {
    const admin = await frogbot.create({
      collection: 'users',
      data: { email: `owner-${Date.now()}@example.com`, password, roles: ['admin'] },
      overrideAccess: true,
    });

    return frogbot.createRequest({ user: admin });
  };

  beforeAll(async () => {
    databaseDir = await mkdtemp(join(tmpdir(), 'frogbot-test-roles-from-claims-'));

    const config = await buildConfig({
      secret: 'roles-from-claims-test-secret',
      serverURL: baseURL,
      db: await getTestDatabaseAdapter({
        sqlite: sqliteAdapter({ client: { url: `file:${join(databaseDir, 'roles.db')}` } }),
      }),
      admin: { user: 'users', importMap: { autoGenerate: false } },
      typescript: { autoGenerate: false },
      collections: [users()],
      plugins: [
        vouchedMethod(),
        pauseAfter(),
        rolesPlugin({
          roles: ['admin', 'member', 'owner'],
          rolesFieldAccess: { update: allow('admin') },
          fromClaims,
        }),
      ],
    });

    frogbot = await new FrogBot().init({ config, disableOnInit: true });
  });

  afterAll(async () => {
    await frogbot?.destroy();
    if (databaseDir) await rm(databaseDir, { recursive: true, force: true });
  });

  it('writes the mapped roles on an Okta sign-in and records the method', async () => {
    const response = await signIn('okta', 'dana@example.com', { groups: ['app-admins'] });

    expect(response.status).toBe(200);
    expect(await find('dana@example.com')).toMatchObject({
      roles: ['admin', 'member'],
      rolesSyncedBy: 'okta',
    });
  });

  it('removes a role at the next sign-in once the group is gone', async () => {
    await signIn('okta', 'leaver@example.com', { groups: ['app-admins'] });
    await signIn('okta', 'leaver@example.com', { groups: ['app-users'] });

    expect((await find('leaver@example.com'))?.roles).toEqual(['member']);
  });

  it('refuses a sign-in through an unlisted method for a user a listed method manages', async () => {
    await signIn('okta', 'sam@example.com', { groups: ['app-admins'] });
    const response = await signIn('google', 'sam@example.com');

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      detail: "This account's roles come from Okta, so sign in with Okta.",
    });
    expect(await find('sam@example.com')).toMatchObject({
      roles: ['admin', 'member'],
      rolesSyncedBy: 'okta',
    });
  });

  it('lets an account made by hand sign in through an unlisted method, keeping its roles', async () => {
    await frogbot.create({
      collection: 'users',
      data: { email: 'guest@example.com', password, roles: ['owner'] },
      overrideAccess: true,
    });

    const response = await signIn('google', 'guest@example.com');

    expect(response.status).toBe(200);
    expect(await find('guest@example.com')).toMatchObject({ roles: ['owner'] });
  });

  it('refuses a listed method that requested no claims, and leaves the roles alone', async () => {
    await frogbot.create({
      collection: 'users',
      data: { email: 'noclaims@example.com', password, roles: ['member'] },
      overrideAccess: true,
    });

    const response = await signIn('partner', 'noclaims@example.com');

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await find('noclaims@example.com')).toMatchObject({ roles: ['member'] });
    expect((await find('noclaims@example.com'))?.rolesSyncedBy ?? null).toBeNull();
  });

  it('refuses the sign-in when the mapping throws, discarding a new user', async () => {
    const response = await signIn('okta', 'throws-new@example.com', { groups: ['throws'] });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await find('throws-new@example.com')).toBeUndefined();
  });

  it('refuses the sign-in when the mapping throws, leaving an existing user unchanged', async () => {
    await signIn('okta', 'throws-old@example.com', { groups: ['app-admins'] });
    const response = await signIn('okta', 'throws-old@example.com', { groups: ['throws'] });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect((await find('throws-old@example.com'))?.roles).toEqual(['admin', 'member']);
  });

  it('clears the roles when the mapping returns none', async () => {
    await signIn('okta', 'nobody@example.com', { groups: ['app-admins'] });
    await signIn('okta', 'nobody@example.com', { groups: ['nobody'] });

    expect((await find('nobody@example.com'))?.roles).toEqual([]);
  });

  it('stores a role the mapping returns twice once', async () => {
    await signIn('okta', 'twice@example.com', { groups: ['twice'] });

    expect((await find('twice@example.com'))?.roles).toEqual(['admin', 'member']);
  });

  it('refuses a password login for a user a listed method manages, keeping the roles', async () => {
    await signIn('okta', 'pw@example.com', { groups: ['app-admins'] });
    const user = await find('pw@example.com');

    await frogbot.update({
      collection: 'users',
      id: user!.id,
      data: { password },
      overrideAccess: true,
    });

    await expect(
      frogbot.login({ collection: 'users', data: { email: 'pw@example.com', password } }),
    ).rejects.toMatchObject({ code: 'auth.forbidden' });

    const response = await frogbot.handleRequest(
      new Request(new URL('/api/users/login', baseURL), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'pw@example.com', password }),
      }),
    );

    expect(response.status).toBe(403);
    expect(await response.text()).toContain('sign in with Okta');
    expect((await find('pw@example.com'))?.roles).toEqual(['admin', 'member']);
  });

  it('lets an account made by hand log in with a password', async () => {
    await frogbot.create({
      collection: 'users',
      data: { email: 'pw-hand@example.com', password, roles: ['admin'] },
      overrideAccess: true,
    });

    const { token } = await frogbot.login({
      collection: 'users',
      data: { email: 'pw-hand@example.com', password },
    });

    expect(token).toEqual(expect.any(String));
  });

  it('writes roles before a later beforeSignIn hook pauses the sign-in', async () => {
    const response = await signIn('okta', 'pause@example.com', { groups: ['app-admins'] });

    expect(response.status).toBe(303);
    expect((await find('pause@example.com'))?.roles).toEqual(['admin', 'member']);
  });

  it('hands later beforeSignIn hooks the roles it just wrote', async () => {
    await signIn('okta', 'later@example.com', { groups: ['app-admins'] });

    expect(seenByLaterHook.get('later@example.com')).toEqual(['admin', 'member']);

    await signIn('okta', 'later@example.com', { groups: ['app-users'] });

    expect(seenByLaterHook.get('later@example.com')).toEqual(['member']);
  });

  it('refuses the sign-in and writes nothing when the mapping returns an unlisted role', async () => {
    const response = await signIn('okta', 'broken@example.com', { groups: ['broken'] });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await find('broken@example.com')).toBeUndefined();
  });

  it("refuses an admin's change to a synced user's roles but allows it on an account made by hand", async () => {
    await signIn('okta', 'synced@example.com', { groups: ['app-users'] });
    const synced = await find('synced@example.com');
    const contractor = await frogbot.create({
      collection: 'users',
      data: { email: 'contractor@example.com', password },
      overrideAccess: true,
    });

    const req = await asAdmin();
    const update = (id: number | string) =>
      frogbot.update({
        collection: 'users',
        id,
        data: { roles: ['owner'] },
        req,
        overrideAccess: false,
      });

    await expect(update(synced!.id)).rejects.toMatchObject({ status: 403 });

    await update(contractor.id);

    expect((await find('synced@example.com'))?.roles).toEqual(['member']);
    expect((await find('contractor@example.com'))?.roles).toEqual(['owner']);
  });

  const restAdmin = async () => {
    const email = `rest-admin-${Date.now()}-${Math.random()}@example.com`;

    await frogbot.create({
      collection: 'users',
      data: { email, password, roles: ['admin'] },
      overrideAccess: true,
    });

    return (await frogbot.login({ collection: 'users', data: { email, password } })).token;
  };

  const patch = async (path: string, body: unknown) =>
    frogbot.handleRequest(
      new Request(new URL(path, baseURL), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', authorization: `JWT ${await restAdmin()}` },
        body: JSON.stringify(body),
      }),
    );

  it("refuses a REST change to a synced user's roles with 403", async () => {
    await signIn('okta', 'unlock@example.com', { groups: ['app-users'] });
    const user = await find('unlock@example.com');

    const response = await patch(`/api/users/${user!.id}`, {
      rolesSyncedBy: null,
      roles: ['owner'],
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      detail: 'Roles for this user are managed by Okta.',
    });
    expect(await find('unlock@example.com')).toMatchObject({
      roles: ['member'],
      rolesSyncedBy: 'okta',
    });
  });

  it('saves a synced user when the roles sent are the stored ones, in any order', async () => {
    await signIn('okta', 'resave@example.com', { groups: ['app-admins'] });
    const user = await find('resave@example.com');

    const response = await patch(`/api/users/${user!.id}`, {
      roles: ['member', 'admin'],
      nickname: 'Re',
    });

    expect(response.status).toBe(200);
    expect(await find('resave@example.com')).toMatchObject({
      roles: ['admin', 'member'],
      nickname: 'Re',
    });
  });

  it('refuses a bulk REST change that includes a synced user, and changes only the others', async () => {
    await signIn('okta', 'bulk-synced@example.com', { groups: ['app-users'] });

    await frogbot.create({
      collection: 'users',
      data: { email: 'bulk-hand@example.com', password, roles: ['member'] },
      overrideAccess: true,
    });

    const response = await patch(
      '/api/users?where[email][in]=bulk-synced@example.com,bulk-hand@example.com',
      { roles: ['owner'] },
    );

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect((await response.json()).errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ message: 'Roles for this user are managed by Okta.' }),
      ]),
    );
    expect((await find('bulk-synced@example.com'))?.roles).toEqual(['member']);
    expect((await find('bulk-hand@example.com'))?.roles).toEqual(['owner']);
  });

  it('lets an admin edit a user whose syncing method has since left fromClaims', async () => {
    const user = await frogbot.create({
      collection: 'users',
      data: { email: 'retired@example.com', password, roles: ['admin'] },
      overrideAccess: true,
    });

    await frogbot.db.updateOne({
      collection: 'users',
      id: user.id,
      data: { rolesSyncedBy: 'retired-method' },
    });

    await frogbot.update({
      collection: 'users',
      id: user.id,
      data: { roles: ['owner'] },
      req: await asAdmin(),
      overrideAccess: false,
    });

    expect(await find('retired@example.com')).toMatchObject({
      roles: ['owner'],
      rolesSyncedBy: 'retired-method',
    });

    const read = (await frogbot.findByID({
      collection: 'users',
      id: user.id,
      overrideAccess: true,
    })) as User & { rolesManagedBy?: string | null };

    expect(read.rolesManagedBy ?? null).toBeNull();

    const { token } = await frogbot.login({
      collection: 'users',
      data: { email: 'retired@example.com', password },
    });

    expect(token).toEqual(expect.any(String));
  });

  it('shows the label of the method that synced the roles, read-only', async () => {
    await signIn('okta', 'label@example.com', { groups: ['app-users'] });
    const user = await find('label@example.com');
    const read = await frogbot.findByID({
      collection: 'users',
      id: user!.id,
      overrideAccess: true,
    });

    expect(read).toMatchObject({ rolesSyncedBy: 'okta', rolesManagedBy: 'Okta' });
  });

  const configWith = async (options: RolesPluginOptions) =>
    buildConfig({
      secret: 'roles-from-claims-test-secret',
      serverURL: baseURL,
      db: sqliteAdapter({ client: { url: `file:${join(databaseDir, 'unused.db')}` } }),
      admin: { user: 'users', importMap: { autoGenerate: false } },
      typescript: { autoGenerate: false },
      collections: [users()],
      plugins: [rolesPlugin(options)],
    });

  it('refuses a fromClaims method that is not one of the collection sign-in methods', async () => {
    await expect(
      configWith({ roles: ['admin'], fromClaims: { otka: () => ['admin'] } }),
    ).rejects.toThrow("fromClaims method 'otka' is not a sign-in method of 'users'.");
  });

  it('refuses fromClaims when users is not an auth collection', async () => {
    await expect(
      buildConfig({
        secret: 'roles-from-claims-test-secret',
        serverURL: baseURL,
        db: sqliteAdapter({ client: { url: `file:${join(databaseDir, 'unused.db')}` } }),
        admin: { user: 'members', importMap: { autoGenerate: false } },
        typescript: { autoGenerate: false },
        collections: [
          { slug: 'members', auth: true, fields: [] },
          { slug: 'users', fields: [] },
        ],
        plugins: [rolesPlugin({ roles: ['admin'], fromClaims })],
      }),
    ).rejects.toThrow('fromClaims needs an auth-enabled users collection.');
  });

  it('refuses fromClaims without roles', async () => {
    await expect(configWith({ fromClaims })).rejects.toThrow('fromClaims needs roles listed');
  });
});

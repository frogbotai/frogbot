import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ValidationError } from 'payload';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { buildSignInEndpoints } from '../../../../packages/frogbot/src/auth/signIn/endpoints.js';
import { resolveSignInIdentity } from '../../../../packages/frogbot/src/auth/signIn/identity.js';
import { generateImportMap } from '../../../../packages/frogbot/src/bin/generateImportMap/index.js';
import { sanitize } from '../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { definePiece } from '../../../../packages/frogbot/src/pieces/definePiece.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';
import { memoryKV } from '../connections/oauth/fixtures.js';

const oauth = { clientId: 'client', clientSecret: 'private-app-secret' };
const createIdentity = definePiece({
  slug: 'identity',
  label: 'Identity',
  auth: z.object({ access_token: z.string() }),
  client: ({ auth }: { auth: unknown }) => auth,
  oauth: {
    authorizationUrl: 'https://identity.example/authorize',
    tokenUrl: 'https://identity.example/token',
    scopes: { catalog: { email: 'email' }, defaults: ['email'] },
    account: () =>
      Promise.resolve({ id: 'account', label: 'Account', email: 'person@example.com' }),
  },
  actions: [],
});

const method = createIdentity({ oauth, slug: 'work' });
const config = (auth: unknown = { signIn: [method] }, fields: unknown[] = []): FrogBotConfig => ({
  secret: 'test-secret',
  db: {} as FrogBotConfig['db'],
  collections: [{ slug: 'users', auth, fields }] as FrogBotConfig['collections'],
});

const CREATE_FIRST_USER_VIEW = '@frogbotai/ui/admin/rsc#CreateFirstUserView';
const dirs: string[] = [];

afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('collection sign-in configuration', () => {
  it('wires native methods, scoped endpoints and safe admin metadata without a connection collection', async () => {
    const result = sanitize({
      ...config(),
      admin: { user: 'users', components: { afterLogin: ['custom#AfterLogin'] } },
      collections: [
        ...config().collections,
        { slug: 'customers', auth: { signIn: [method] }, fields: [] },
      ],
    });

    const built = await result._internal.payloadConfig;

    for (const slug of ['users', 'customers']) {
      const collection = built.collections.find((entry) => entry.slug === slug)!;

      expect(collection.auth).not.toHaveProperty('signIn');
      expect(collection.auth.disableLocalStrategy).toBeFalsy();
      expect(collection.custom.frogbot.signIn).toEqual([
        { slug: 'work', piece: 'identity', label: 'Identity' },
      ]);
      expect(collection.endpoints).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: '/sign-in/:piece', method: 'get' }),
          expect.objectContaining({ path: '/sign-in/:piece/callback', method: 'get' }),
        ]),
      );
      expect(JSON.stringify(collection.custom)).not.toContain(oauth.clientSecret);
    }

    expect(built.admin.components.afterLogin).toEqual([
      'custom#AfterLogin',
      '@frogbotai/ui/admin/rsc#SignInButtons',
    ]);
    expect(result.connections.enabled).toBe(false);
    expect(built.collections.some(({ slug }) => slug === 'connections')).toBe(false);
  });

  it('does not add admin buttons for another collection’s methods', async () => {
    const result = sanitize({
      ...config(true),
      admin: { user: 'users' },
      collections: [
        ...config(true).collections,
        { slug: 'customers', auth: { signIn: [method] }, fields: [] },
      ],
    });

    expect((await result._internal.payloadConfig).admin.components.afterLogin ?? []).not.toContain(
      '@frogbotai/ui/admin/rsc#SignInButtons',
    );
  });

  it.each([
    [{ signIn: {} }, 'array'],
    [{ signIn: [method, method] }, 'duplicate'],
    [{ signIn: [{}] }, 'piece instances'],
    [{ signIn: [createIdentity({})] }, 'factory OAuth'],
    [{ signIn: [method], disableLocalStrategy: true }, 'enableFields'],
    [{ signIn: [method], disableLocalStrategy: { optionalPassword: true } }, 'enableFields'],
    [{ signIn: [method], loginWithUsername: { allowEmailLogin: false } }, 'unique email'],
  ])('rejects incompatible auth %j', (auth, message) => {
    expect(() => sanitize(config(auth))).toThrow(message);
  });

  it('rejects a recipe without account lookup', () => {
    const piece = definePiece({
      slug: 'no-account',
      label: 'No account',
      actions: [],
      auth: z.object({ access_token: z.string() }),
      client: ({ auth }: { auth: unknown }) => auth,
      oauth: {
        authorizationUrl: 'https://example.com',
        tokenUrl: 'https://example.com',
        scopes: { catalog: {}, defaults: [] },
      },
    })({ oauth });

    expect(() => sanitize(config({ signIn: [piece] }))).toThrow('account function');
  });

  it.each([
    { name: 'email', type: 'email', unique: false },
    { name: 'email', type: 'text' },
    { name: 'email', type: 'email', localized: true },
    { name: 'email', type: 'email', virtual: true },
  ])('rejects incompatible email override %j', (field) => {
    expect(() => sanitize(config(undefined, [field]))).toThrow('email field');
  });

  it('carries the method icon to the admin metadata and checks its name', async () => {
    const withIcon = (icon?: string, admin?: object) =>
      definePiece({
        slug: 'branded',
        label: 'Branded',
        ...(icon ? { icon } : {}),
        ...(admin ? { admin } : {}),
        auth: z.object({ access_token: z.string() }),
        client: ({ auth }: { auth: unknown }) => auth,
        oauth: {
          authorizationUrl: 'https://identity.example/authorize',
          tokenUrl: 'https://identity.example/token',
          scopes: { catalog: { email: 'email' }, defaults: ['email'] },
          account: () => Promise.resolve({ id: 'a', label: 'A', email: 'a@example.com' }),
        },
        actions: [],
      })({ oauth });

    const signIn = async (piece: ReturnType<typeof withIcon>) =>
      (await sanitize(config({ signIn: [piece] }))._internal.payloadConfig).collections.find(
        ({ slug }) => slug === 'users',
      )!.custom.frogbot.signIn;

    expect(await signIn(withIcon('key-round'))).toEqual([
      { slug: 'branded', piece: 'branded', label: 'Branded', icon: 'key-round' },
    ]);
    expect(() => sanitize(config({ signIn: [withIcon('not-an-icon')] }))).toThrow(
      "Unknown admin icon 'not-an-icon'",
    );
    expect(
      await signIn(withIcon(undefined, { icon: 'data:image/svg+xml;base64,PHN2Zy8+' })),
    ).toEqual([{ slug: 'branded', piece: 'branded', label: 'Branded' }]);
  });

  it('maps a component-path method icon into the import map', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'frogbot-sign-in-icon-'));
    dirs.push(dir);
    const piece = definePiece({
      slug: 'acme',
      label: 'Acme',
      icon: './src/components/AcmeMark#AcmeMark',
      auth: z.object({ access_token: z.string() }),
      client: ({ auth }: { auth: unknown }) => auth,
      oauth: {
        authorizationUrl: 'https://identity.example/authorize',
        tokenUrl: 'https://identity.example/token',
        scopes: { catalog: { email: 'email' }, defaults: ['email'] },
        account: () => Promise.resolve({ id: 'a', label: 'A', email: 'a@example.com' }),
      },
      actions: [],
    })({ oauth });

    const payloadConfig = await sanitize(config({ signIn: [piece] }))._internal.payloadConfig;
    payloadConfig.admin.importMap.baseDir = dir;
    payloadConfig.admin.importMap.importMapFile = join(dir, 'importMap.js');

    await generateImportMap(payloadConfig);

    expect(await readFile(join(dir, 'importMap.js'), 'utf8')).toContain(
      "'./src/components/AcmeMark#AcmeMark'",
    );
  });

  it('retains identity and session fields for an OAuth-only collection', async () => {
    const result = sanitize(
      config({
        signIn: [method],
        disableLocalStrategy: { enableFields: true, optionalPassword: true },
      }),
    );

    const users = (await result._internal.payloadConfig).collections.find(
      ({ slug }) => slug === 'users',
    )!;

    expect(users.flattenedFields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'email', unique: true }),
        expect.objectContaining({ name: 'sessions', type: 'array' }),
      ]),
    );
  });
});

describe('create-first-user view registration', () => {
  it('registers the sign-in create-first-user view without adding metadata', async () => {
    const built = await sanitize(config())._internal.payloadConfig;

    expect(built.admin.components.views?.createFirstUser).toEqual({
      Component: CREATE_FIRST_USER_VIEW,
    });
  });

  it('keeps an app-defined create-first-user view', async () => {
    const built = await sanitize({
      ...config(),
      admin: { components: { views: { createFirstUser: { Component: 'app#FirstUser' } } } },
    })._internal.payloadConfig;

    expect(built.admin.components.views?.createFirstUser).toMatchObject({
      Component: 'app#FirstUser',
    });
  });

  it.each([
    ['no sign-in methods', config(true)],
    [
      'sign-in methods on another collection',
      {
        ...config(true),
        admin: { user: 'users' },
        collections: [
          ...config(true).collections,
          { slug: 'customers', auth: { signIn: [method] }, fields: [] },
        ],
      },
    ],
  ])('adds no create-first-user view with %s', async (_, input) => {
    const built = await sanitize(input)._internal.payloadConfig;

    expect(built.admin.components.views).not.toHaveProperty('createFirstUser');
  });

  it.each([
    ['without', true, 0],
    ['with', { signIn: [method] }, 1],
  ])('maps the create-first-user view %s sign-in methods', async (_, auth, count) => {
    const dir = await mkdtemp(join(tmpdir(), 'frogbot-sign-in-importmap-'));
    dirs.push(dir);
    const payloadConfig = await sanitize(config(auth))._internal.payloadConfig;
    payloadConfig.admin.importMap.baseDir = dir;
    payloadConfig.admin.importMap.importMapFile = join(dir, 'importMap.js');

    await generateImportMap(payloadConfig);
    const output = await readFile(join(dir, 'importMap.js'), 'utf8');

    expect(output.split(`'${CREATE_FIRST_USER_VIEW}'`).length - 1).toBe(count);
  });
});

describe('sign-in callback address', () => {
  it("names a setup error for a serverURL that isn't an address", async () => {
    const [start] = buildSignInEndpoints({ collectionSlug: 'users', methods: [method] });
    const response = await start.handler({
      url: 'https://app.test/api/users/sign-in/work',
      routeParams: { piece: 'work' },
      headers: new Headers(),
      frogbot: {
        logger: { error: vi.fn(), warn: vi.fn() },
        config: {
          _internal: {
            payloadConfig: Promise.resolve({
              serverURL: 'not a url',
              routes: { api: '/api', admin: '/admin' },
              admin: { user: 'users' },
              cookiePrefix: 'payload',
            }),
          },
        },
      },
    } as unknown as FrogBotRequest);

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: 'oauth.configuration' });
  });
});

describe('sign-in identity matching', () => {
  const setup = () => {
    const find = vi.fn();
    const create = vi.fn();
    const req = {
      t: () => 'Value must be unique',
      payload: { db: { name: 'postgres' }, collections: {} },
      frogbot: {
        kv: memoryKV().kv,
        db: { find },
        create,
        config: {
          _internal: {
            payloadConfig: Promise.resolve({
              collections: [{ slug: 'users', auth: { verify: true }, trash: true }],
            }),
          },
        },
      },
    } as unknown as FrogBotRequest;

    return {
      req,
      find,
      create,
      resolve: (email: unknown = 'person@example.com') =>
        resolveSignInIdentity({ req, collectionSlug: 'users', email }),
    };
  };

  it('normalizes email and excludes trash using an authoritative collection-scoped query', async () => {
    const { resolve, find, create } = setup();
    find.mockResolvedValue({ docs: [{ id: 1, email: 'person@example.com', _verified: true }] });

    expect(await resolve(' Person@Example.com ')).toEqual({ id: 1, created: false });
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'users',
        limit: 2,
        where: {
          and: [{ email: { equals: 'person@example.com' } }, { deletedAt: { exists: false } }],
        },
      }),
    );
    expect(create).not.toHaveBeenCalled();
  });

  it.each([undefined, '', ' ', 'bad', 'a@b', 12])(
    'rejects invalid account email %j',
    async (email) => {
      const { req, find } = setup();

      await expect(resolveSignInIdentity({ req, collectionSlug: 'users', email })).rejects.toThrow(
        'account',
      );
      expect(find).not.toHaveBeenCalled();
    },
  );

  it.each([
    [{ id: 1, email: 'person@example.com', _verified: false }],
    [{ id: 1, email: 'person@example.com' }],
    [
      { id: 1, email: 'person@example.com', _verified: true },
      { id: 2, email: 'person@example.com', _verified: true },
    ],
  ])('fails closed for ambiguous or locally unverified identity %j', async (...docs) => {
    const { resolve, find, create } = setup();
    find.mockResolvedValue({ docs });

    await expect(resolve()).rejects.toThrow('account');
    expect(create).not.toHaveBeenCalled();
  });

  it('recovers only an email uniqueness conflict by re-reading the winning user', async () => {
    const { resolve, find, create } = setup();

    find
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({ docs: [{ id: 2, email: 'person@example.com', _verified: true }] });

    create.mockRejectedValue(
      new ValidationError({ errors: [{ path: 'email', message: 'Value must be unique' }] }),
    );

    expect(await resolve()).toEqual({ id: 2, created: false });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        disableVerificationEmail: true,
        data: {
          email: 'person@example.com',
          _verified: true,
          password: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        },
      }),
    );
  });

  it('does not swallow create hook failures', async () => {
    const { resolve, find, create } = setup();
    find.mockResolvedValue({ docs: [] });
    create.mockRejectedValue(new Error('denied'));

    await expect(resolve()).rejects.toThrow('denied');
    expect(find).toHaveBeenCalledTimes(3);
  });
});

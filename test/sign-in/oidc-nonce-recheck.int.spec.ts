import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { createOidc } from '@frogbotai/piece-oidc';
import { serve } from '@hono/node-server';
import { buildConfig, type FrogBotInstance } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { getTestDatabaseAdapter } from '../__helpers/shared/db/getTestDatabaseAdapter.js';

const CLIENT_ID = 'frogbot-app';

type Person = { sub: string; email: string; email_verified?: boolean };

const jwt = (claims: Record<string, unknown>) =>
  [{ alg: 'none' }, claims, 'sig']
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.');

describe('OpenID Connect nonce, re-check at c213ff4', () => {
  let frogbot: FrogBotInstance;
  let app: ReturnType<typeof serve>;
  let stub: ReturnType<typeof serve>;
  let baseURL: string;
  let idpURL: string;
  let databaseDir: string;
  let idToken: ((valid: Record<string, unknown>) => Record<string, unknown>) | undefined;
  const codes = new Map<string, { person: Person; nonce: string | null }>();
  const tokens = new Map<string, Person>();

  const request = (path: string | URL, init: RequestInit = {}) =>
    fetch(new URL(path, baseURL), { ...init, redirect: 'manual' });

  const begin = async (path: string, person: Person, headers: Record<string, string> = {}) => {
    const started = await request(path, { headers });

    expect(started.status).toBe(302);

    const authorize = new URL(started.headers.get('location')!);
    const code = `code-${codes.size}-${Math.random()}`;
    codes.set(code, { person, nonce: authorize.searchParams.get('nonce') });

    return {
      authorize,
      code,
      state: authorize.searchParams.get('state')!,
      redirectUri: authorize.searchParams.get('redirect_uri')!,
      cookie: started.headers.get('set-cookie')!.split(';')[0],
    };
  };

  const finish = (flow: { code: string; state: string; redirectUri: string; cookie: string }) => {
    const callback = new URL(flow.redirectUri);
    callback.searchParams.set('code', flow.code);
    callback.searchParams.set('state', flow.state);

    return request(callback, { headers: { cookie: flow.cookie } });
  };

  const whoami = async (response: Response, collection = 'users') => {
    const cookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith('frogbot-token='))
      ?.split(';')[0];

    if (!cookie) return;
    const me = await request(`/api/${collection}/me`, { headers: { cookie, origin: baseURL } });

    return (await me.json()).user?.email as string | undefined;
  };

  async function idp(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    const issuer = `${idpURL}/t`;

    if (pathname.endsWith('/.well-known/openid-configuration')) {
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/v1/authorize?nonce=planted&nonce=planted2&keep=1`,
        token_endpoint: `${issuer}/v1/token`,
        userinfo_endpoint: `${issuer}/v1/userinfo`,
        code_challenge_methods_supported: ['S256'],
      });
    }

    if (req.method === 'POST' && pathname.endsWith('/v1/token')) {
      const body = new URLSearchParams(await req.text());
      const entry = codes.get(body.get('code') ?? '');
      if (!entry) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      const token = `token-${tokens.size}`;
      tokens.set(token, entry.person);

      const valid = {
        iss: issuer,
        aud: CLIENT_ID,
        sub: entry.person.sub,
        nonce: entry.nonce,
        exp: Math.floor(Date.now() / 1000) + 600,
      };

      return Response.json({
        access_token: token,
        token_type: 'Bearer',
        expires_in: 600,
        id_token: jwt(idToken ? idToken(valid) : valid),
      });
    }

    if (pathname.endsWith('/v1/userinfo')) {
      const person = tokens.get(req.headers.get('authorization')?.slice('Bearer '.length) ?? '');
      if (!person) return Response.json({ error: 'invalid_token' }, { status: 401 });

      return Response.json(person);
    }

    return new Response(null, { status: 404 });
  }

  const listen = (fetch: (req: Request) => Response | Promise<Response>) =>
    new Promise<{ server: ReturnType<typeof serve>; url: string }>((resolve) => {
      const server = serve({ fetch, port: 0, hostname: '127.0.0.1' }, (address) =>
        resolve({ server, url: `http://127.0.0.1:${address.port}` }),
      );
    });

  let authorization: string;

  beforeAll(async () => {
    databaseDir = await mkdtemp(join(tmpdir(), 'frogbot-test-oidc-nonce-'));
    ({ server: stub, url: idpURL } = await listen(idp));
    ({ server: app, url: baseURL } = await listen((req) => frogbot.handleRequest(req)));

    const oauth = { clientId: CLIENT_ID, clientSecret: 'oidc-secret' };
    const issuer = `${idpURL}/t`;
    const signIn = () => [
      createOidc({ issuer, oauth, slug: 'sso' }),
      createOidc({ issuer, oauth, slug: 'other' }),
    ];

    const config = await buildConfig({
      secret: 'oidc-nonce-test-secret',
      serverURL: baseURL,
      db: await getTestDatabaseAdapter({
        sqlite: sqliteAdapter({ client: { url: `file:${join(databaseDir, 'oidc.db')}` } }),
      }),
      admin: { user: 'users', importMap: { autoGenerate: false } },
      typescript: { autoGenerate: false },
      collections: [
        { slug: 'users', access: { create: () => false }, auth: { signIn: signIn() }, fields: [] },
        {
          slug: 'customers',
          access: { create: () => false },
          auth: { signIn: signIn() },
          fields: [],
        },
      ],
      connections: [{ piece: createOidc({ issuer, oauth }), oauth: true }],
    });

    frogbot = await new FrogBot().init({ config, disableOnInit: true });

    for (const collection of ['users', 'customers']) {
      for (const email of ['kate@example.com', 'mallory@example.com']) {
        await frogbot.create({
          collection,
          data: { email, password: 'correct horse battery staple' },
          overrideAccess: true,
        });
      }
    }

    const login = await request('/api/users/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'kate@example.com', password: 'correct horse battery staple' }),
    });

    authorization = `JWT ${(await login.json()).token}`;
  });

  afterAll(async () => {
    for (const server of [app, stub]) {
      if (server) {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
      }
    }

    await frogbot?.destroy();
    if (databaseDir) await rm(databaseDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    idToken = undefined;
  });

  const kate = { sub: 'kate', email: 'kate@example.com', email_verified: true };
  const mallory = { sub: 'mallory', email: 'mallory@example.com', email_verified: true };

  it('control: signs kate in', async () => {
    expect(await whoami(await finish(await begin('/api/users/sign-in/sso', kate)))).toBe(
      'kate@example.com',
    );
  });

  it('sends exactly one fresh 256-bit nonce, never one planted in the authorization endpoint', async () => {
    const seen = new Set<string>();

    for (let index = 0; index < 5; index++) {
      const { authorize } = await begin('/api/users/sign-in/sso', kate);
      const nonces = authorize.searchParams.getAll('nonce');

      expect(nonces).toHaveLength(1);
      expect(nonces[0]).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(nonces[0]).not.toBe(authorize.searchParams.get('state'));
      expect(authorize.searchParams.get('keep')).toBe('1');

      seen.add(nonces[0]);
    }

    expect(seen.size).toBe(5);
  });

  it.each<[string, (valid: Record<string, unknown>) => Record<string, unknown>]>([
    ['no nonce', ({ nonce: _nonce, ...valid }) => valid],
    ['an empty nonce', (valid) => ({ ...valid, nonce: '' })],
    ['a null nonce', (valid) => ({ ...valid, nonce: null })],
    ['the nonce in an array', (valid) => ({ ...valid, nonce: [valid.nonce] })],
    ['the nonce padded', (valid) => ({ ...valid, nonce: `${String(valid.nonce)} ` })],
    ['the nonce upper-cased', (valid) => ({ ...valid, nonce: String(valid.nonce).toUpperCase() })],
    ['the planted nonce', (valid) => ({ ...valid, nonce: 'planted' })],
  ])('refuses an ID token with %s', async (_name, change) => {
    idToken = change;

    expect(await whoami(await finish(await begin('/api/users/sign-in/sso', kate)))).toBeUndefined();
  });

  it.each([
    ['another flow of the same method', '/api/users/sign-in/sso', '/api/users/sign-in/sso'],
    ['another instance of the same issuer', '/api/users/sign-in/other', '/api/users/sign-in/sso'],
    ['another collection', '/api/customers/sign-in/sso', '/api/users/sign-in/sso'],
    ['a link flow', '/api/connections/oidc/authorize', '/api/users/sign-in/sso'],
  ])("refuses a code minted for %s in the attacker's flow", async (_name, victimPath, path) => {
    const victim = await begin(victimPath, kate, { authorization });
    const attacker = await begin(path, mallory);

    expect(await whoami(await finish({ ...attacker, code: victim.code }))).toBeUndefined();
    expect(await whoami(await finish({ ...attacker, code: victim.code }))).toBeUndefined();
  });

  it('refuses a replayed callback', async () => {
    const flow = await begin('/api/users/sign-in/sso', kate);

    expect(await whoami(await finish(flow))).toBe('kate@example.com');
    expect(await whoami(await finish(flow))).toBeUndefined();
  });

  it('links an issuer recipe as a connection', async () => {
    const flow = await begin('/api/connections/oidc/authorize', kate, { authorization });

    expect(flow.authorize.searchParams.getAll('nonce')).toHaveLength(1);

    const response = await finish(flow);
    const rows = await frogbot.find({ collection: 'connections', overrideAccess: true });

    expect({ status: response.status, rows: rows.totalDocs }).toEqual({ status: 200, rows: 1 });
  });
});

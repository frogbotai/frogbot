import { createHash } from 'node:crypto';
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

type Person = { sub: string; email: unknown; email_verified?: unknown };

const jwt = (claims: Record<string, unknown>) =>
  [{ alg: 'none' }, claims, 'sig']
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.');

const methods: Record<string, string[] | undefined> = {
  sso: ['S256'],
  lower: ['s256'],
  plain: ['plain'],
  empty: [],
  lying: ['S256'],
};

describe('OpenID Connect sign-in attacks, re-check at 9be1b78', () => {
  let frogbot: FrogBotInstance;
  let app: ReturnType<typeof serve>;
  let stub: ReturnType<typeof serve>;
  let baseURL: string;
  let idpURL: string;
  let databaseDir: string;
  let idToken: ((valid: Record<string, unknown>) => Record<string, unknown>) | undefined;
  let tokenExtras: Record<string, unknown> = {};
  const codes = new Map<
    string,
    { person: Person; challenge: string; redirectUri: string; nonce: string | null }
  >();

  const tokens = new Map<string, Person>();

  const request = (path: string | URL, init: RequestInit = {}) =>
    fetch(new URL(path, baseURL), { ...init, redirect: 'manual' });

  const begin = async (method: string, person: Person) => {
    const started = await request(`/api/users/sign-in/${method}`);

    expect(started.status).toBe(302);

    const authorize = new URL(started.headers.get('location')!);
    const code = `code-${codes.size}-${Math.random()}`;

    codes.set(code, {
      person,
      challenge: authorize.searchParams.get('code_challenge')!,
      nonce: authorize.searchParams.get('nonce'),
      redirectUri: authorize.searchParams.get('redirect_uri')!,
    });

    return {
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

  const signIn = async (method: string, person: Person) => finish(await begin(method, person));

  const whoami = async (response: Response) => {
    const cookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith('frogbot-token='))
      ?.split(';')[0];

    if (!cookie) return;
    const me = await request('/api/users/me', { headers: { cookie, origin: baseURL } });

    return (await me.json()).user?.email as string | undefined;
  };

  async function idp(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    const tenant = pathname.split('/')[1] ?? '';
    const issuer = `${idpURL}/${tenant}`;

    if (req.method === 'GET' && pathname.endsWith('/.well-known/openid-configuration')) {
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/v1/authorize`,
        token_endpoint: `${issuer}/v1/token`,
        userinfo_endpoint: `${issuer}/v1/userinfo`,
        code_challenge_methods_supported: methods[tenant],
      });
    }

    if (req.method === 'POST' && pathname.endsWith('/v1/token')) {
      const body = new URLSearchParams(await req.text());
      const entry = codes.get(body.get('code') ?? '');
      const verifier = body.get('code_verifier') ?? '';
      const pkce =
        tenant === 'lying' ||
        createHash('sha256').update(verifier).digest('base64url') === entry?.challenge;

      if (!entry || entry.redirectUri !== body.get('redirect_uri') || !pkce) {
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }

      codes.delete(body.get('code')!);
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
        ...tokenExtras,
      });
    }

    if (req.method === 'GET' && pathname.endsWith('/v1/userinfo')) {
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

  beforeAll(async () => {
    databaseDir = await mkdtemp(join(tmpdir(), 'frogbot-test-oidc-recheck-'));
    ({ server: stub, url: idpURL } = await listen(idp));
    ({ server: app, url: baseURL } = await listen((req) => frogbot.handleRequest(req)));

    const oauth = { clientId: CLIENT_ID, clientSecret: 'oidc-secret' };
    const config = await buildConfig({
      secret: 'oidc-recheck-test-secret',
      serverURL: baseURL,
      db: await getTestDatabaseAdapter({
        sqlite: sqliteAdapter({ client: { url: `file:${join(databaseDir, 'oidc.db')}` } }),
      }),
      admin: { importMap: { autoGenerate: false } },
      typescript: { autoGenerate: false },
      collections: [
        {
          slug: 'users',
          access: { create: () => false },
          auth: {
            signIn: Object.keys(methods).map((tenant) =>
              createOidc({ issuer: `${idpURL}/${tenant}`, oauth, slug: tenant }),
            ),
          },
          fields: [],
        },
      ],
    });

    frogbot = await new FrogBot().init({ config, disableOnInit: true });

    for (const email of ['kate@example.com', 'mallory@example.com']) {
      await frogbot.create({
        collection: 'users',
        data: { email, password: 'correct horse battery staple' },
        overrideAccess: true,
      });
    }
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
    tokenExtras = {};
  });

  const kate = { sub: 'kate', email: 'kate@example.com', email_verified: true };

  it('control: a correct flow signs kate in', async () => {
    expect(await whoami(await signIn('sso', kate))).toBe('kate@example.com');
  });

  describe('PKCE listing', () => {
    it.each(['lower', 'plain', 'empty'])('refuses to start with %s methods', async (tenant) => {
      const started = await request(`/api/users/sign-in/${tenant}`);

      expect(started.status).toBe(500);
      expect(started.headers.get('location')).toBeNull();
    });

    it("refuses a stolen code in the attacker's flow when the provider lists S256 but ignores the verifier", async () => {
      const victim = await begin('lying', kate);
      const attacker = await begin('lying', { ...kate, sub: 'mallory' });

      expect(await whoami(await finish({ ...attacker, code: victim.code }))).toBeUndefined();
    });
  });

  describe('ID token edges', () => {
    it.each<[string, (valid: Record<string, unknown>) => Record<string, unknown>]>([
      ['exp as a string', (valid) => ({ ...valid, exp: String(valid.exp) })],
      ['exp of now', (valid) => ({ ...valid, exp: Math.floor(Date.now() / 1000) })],
      ['iss with a trailing slash', (valid) => ({ ...valid, iss: `${String(valid.iss)}/` })],
      [
        'aud holding the client twice, no azp',
        (valid) => ({ ...valid, aud: [CLIENT_ID, CLIENT_ID] }),
      ],
      ['aud as an empty array', (valid) => ({ ...valid, aud: [] })],
      ['aud as a prefix of the client', (valid) => ({ ...valid, aud: 'frogbot' })],
      ['aud as a string holding the client', (valid) => ({ ...valid, aud: `x ${CLIENT_ID}` })],
      [
        'two audiences and azp of the other',
        (valid) => ({ ...valid, aud: [CLIENT_ID, 'b'], azp: 'b' }),
      ],
      [
        'a single audience and azp of another client',
        (valid) => ({ ...valid, azp: 'another-client' }),
      ],
      ['sub differing only by case', (valid) => ({ ...valid, sub: 'Kate' })],
      ['sub padded', (valid) => ({ ...valid, sub: ' kate' })],
    ])('refuses an ID token with %s', async (_name, change) => {
      idToken = change;

      expect(await whoami(await signIn('sso', kate))).toBeUndefined();
    });

    it.each([
      ['a number', { id_token: 7 }],
      ['an array', { id_token: [jwt({})] }],
      ['one segment', { id_token: 'abc' }],
      ['token_type as an array', { token_type: ['Bearer'] }],
      ['token_type padded', { token_type: 'Bearer ' }],
      ['token_type missing', { token_type: undefined }],
    ])('refuses a token response with id_token or token_type as %s', async (_name, extras) => {
      tokenExtras = extras;

      expect(await whoami(await signIn('sso', kate))).toBeUndefined();
    });
  });

  describe('email forms', () => {
    it.each([
      ['Kelvin sign', '\u212aate@example.com'],
      ['fullwidth at sign', 'kate\uff20example.com'],
      ['IDN dot', 'kate@example。com'],
      ['IDN domain', 'kate@exämple.com'],
      ['combining mark', 'katé@example.com'],
      ['zero-width space inside', 'ka​te@example.com'],
      ['soft hyphen', 'ka­te@example.com'],
      ['trailing NUL', 'kate@example.com\0'],
      ['quoted local part', '"kate"@example.com'],
      ['trailing dot', 'kate@example.com.'],
    ])('refuses email with %s', async (_name, email) => {
      expect(
        await whoami(await signIn('sso', { sub: 'x', email, email_verified: true })),
      ).toBeUndefined();
    });

    it.each([
      ['no-break space', ' kate@example.com'],
      ['byte order mark', '﻿kate@example.com'],
      ['line separator', 'kate@example.com '],
      ['ideographic space', '　kate@example.com'],
    ])(
      'refuses an email padded with a %s instead of trimming it into kate',
      async (_name, email) => {
        expect(
          await whoami(await signIn('sso', { sub: 'x', email, email_verified: true })),
        ).toBeUndefined();
      },
    );
  });
});

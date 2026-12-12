import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { createOidc } from '@frogbotai/piece-oidc';
import { createOkta } from '@frogbotai/piece-okta';
import { serve } from '@hono/node-server';
import { buildConfig, type FrogBotInstance } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { getTestDatabaseAdapter } from '../__helpers/shared/db/getTestDatabaseAdapter.js';

const CLIENT_ID = 'frogbot-app';
const CLIENT_SECRET = 'oidc-secret';

type Person = { sub: string; email: unknown; name?: string; email_verified?: unknown };

const jwt = (claims: Record<string, unknown>) =>
  [{ alg: 'none' }, claims, 'sig']
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.');

describe('OpenID Connect sign-in attacks', () => {
  let frogbot: FrogBotInstance;
  let app: ReturnType<typeof serve>;
  let stub: ReturnType<typeof serve>;
  let other: ReturnType<typeof serve>;
  let baseURL: string;
  let idpURL: string;
  let otherURL: string;
  let databaseDir: string;
  let tokenExtras: Record<string, unknown> = {};
  let idTokenChange: Record<string, unknown> | null = {};
  let userinfoRedirect: string | undefined;
  const codes = new Map<
    string,
    { person: Person; challenge: string; redirectUri: string; nonce: string | null }
  >();

  const tokens = new Map<string, Person>();

  const request = (path: string | URL, init: RequestInit = {}) =>
    fetch(new URL(path, baseURL), { ...init, redirect: 'manual' });

  const begin = async (method: string, person: Person, query = '') => {
    const started = await request(`/api/users/sign-in/${method}${query}`);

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

  const session = (response: Response) =>
    response.headers
      .getSetCookie()
      .find((value) => value.startsWith('frogbot-token='))
      ?.split(';')[0];

  const whoami = async (response: Response) => {
    const cookie = session(response);
    if (!cookie) return;
    const me = await request('/api/users/me', { headers: { cookie, origin: baseURL } });

    return (await me.json()).user?.email as string | undefined;
  };

  async function idp(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    const discovery = pathname.match(/^(.*)\/\.well-known\/openid-configuration$/);

    if (req.method === 'GET' && discovery) {
      const issuer = `${idpURL}${discovery[1]}`;

      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/v1/authorize`,
        token_endpoint: `${issuer}/v1/token`,
        userinfo_endpoint: `${issuer}/v1/userinfo`,
        ...(discovery[1] === '/nopkce' ? {} : { code_challenge_methods_supported: ['S256'] }),
      });
    }

    if (req.method === 'POST' && pathname.endsWith('/v1/token')) {
      const body = new URLSearchParams(await req.text());
      const entry = codes.get(body.get('code') ?? '');
      const verifier = body.get('code_verifier') ?? '';
      const pkce =
        pathname.startsWith('/nopkce') ||
        createHash('sha256').update(verifier).digest('base64url') === entry?.challenge;

      if (!entry || entry.redirectUri !== body.get('redirect_uri') || !pkce) {
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }

      codes.delete(body.get('code')!);
      const token = `token-${tokens.size}`;
      tokens.set(token, entry.person);

      return Response.json({
        access_token: token,
        token_type: 'Bearer',
        expires_in: 600,
        id_token:
          idTokenChange &&
          jwt({
            iss: `${idpURL}${pathname.slice(0, -'/v1/token'.length)}`,
            aud: CLIENT_ID,
            sub: entry.person.sub,
            nonce: entry.nonce,
            exp: Math.floor(Date.now() / 1000) + 600,
            ...idTokenChange,
          }),
        ...tokenExtras,
      });
    }

    if (req.method === 'GET' && pathname.endsWith('/v1/userinfo')) {
      if (userinfoRedirect) {
        return new Response(null, { status: 302, headers: { location: userinfoRedirect } });
      }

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
    databaseDir = await mkdtemp(join(tmpdir(), 'frogbot-test-oidc-security-'));
    ({ server: stub, url: idpURL } = await listen(idp));
    ({ server: app, url: baseURL } = await listen((req) => frogbot.handleRequest(req)));

    ({ server: other, url: otherURL } = await listen(() =>
      Response.json({ sub: 'elsewhere', email: 'kate@example.com', email_verified: true }),
    ));

    const oauth = { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET };
    const config = await buildConfig({
      secret: 'oidc-security-test-secret',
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
            signIn: [
              createOidc({ issuer: `${idpURL}/sso`, oauth }),
              createOkta({ issuer: `${idpURL}/oauth2/default`, oauth }),
              createOidc({ issuer: `${idpURL}/nopkce`, oauth, slug: 'nopkce' }),
            ],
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
    for (const server of [app, stub, other]) {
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
    tokenExtras = {};
    idTokenChange = {};
    userinfoRedirect = undefined;
  });

  describe('holes found at 427f6b7', () => {
    it('refuses an email that only matches a user after Unicode case folding', async () => {
      const response = await signIn('oidc', {
        sub: 'attacker',
        email: 'Kate@example.com',
        email_verified: true,
      });

      expect(await whoami(response)).toBeUndefined();
      expect(response.status).not.toBe(200);
    });

    it("refuses to start with a provider that doesn't list PKCE, so a stolen code can't be injected", async () => {
      const started = await request('/api/users/sign-in/nopkce');

      expect(started.status).toBe(500);
      expect(started.headers.get('location')).toBeNull();
    });

    it.each<[string, Record<string, unknown> | null]>([
      ['missing', null],
      ['for another person', { sub: 'mallory' }],
      ['from another issuer', { iss: 'https://evil.example' }],
      ['for two apps, authorized for the other', { aud: ['another-client', CLIENT_ID] }],
      ['authorized for another app', { azp: 'another-client' }],
      ['that has expired', { exp: 1 }],
      ["with another sign-in's nonce", { nonce: 'another-sign-in-nonce' }],
      ['without a nonce', { nonce: undefined }],
    ])('refuses an ID token %s', async (_name, change) => {
      idTokenChange = change;

      const response = await signIn('oidc', {
        sub: 'kate',
        email: 'kate@example.com',
        email_verified: true,
      });

      expect(await whoami(response)).toBeUndefined();
    });

    it('refuses an ID token issued by another issuer, for another client and another person', async () => {
      tokenExtras = {
        id_token: jwt({
          iss: 'https://evil.example',
          aud: 'another-client',
          sub: 'someone-else',
          exp: 1,
        }),
      };

      const response = await signIn('oidc', {
        sub: 'kate',
        email: 'kate@example.com',
        email_verified: true,
      });

      expect(await whoami(response)).toBeUndefined();
    });

    it('refuses a token response whose token_type is not Bearer', async () => {
      tokenExtras = { token_type: 'mac' };

      const response = await signIn('oidc', {
        sub: 'kate',
        email: 'kate@example.com',
        email_verified: true,
      });

      expect(await whoami(response)).toBeUndefined();
    });

    it('does not follow a userinfo redirect to another origin', async () => {
      userinfoRedirect = `${otherURL}/userinfo`;

      const response = await signIn('oidc', {
        sub: 'mallory',
        email: 'mallory@example.com',
        email_verified: true,
      });

      expect(await whoami(response)).toBeUndefined();
    });
  });

  describe('attacks that are refused: these pass', () => {
    it.each([
      ['string TRUE', 'TRUE'],
      ['number 1', 1],
      ['string 1', '1'],
      ['array', [true]],
      ['object', { valueOf: 'true' }],
      ['null', null],
      ['padded true', ' true'],
    ])('refuses email_verified as %s on OIDC and Okta', async (_name, email_verified) => {
      for (const method of ['oidc', 'okta']) {
        const response = await signIn(method, {
          sub: 'x',
          email: 'kate@example.com',
          email_verified,
        });

        expect(await whoami(response)).toBeUndefined();
      }
    });

    it.each([
      ['array', ['kate@example.com']],
      ['display form', 'Kate <kate@example.com>'],
      ['two addresses', 'mallory@evil.example,kate@example.com'],
      ['dotless i', 'kate@example.com'.replace('e@', 'ı@').replace('ı@', 'e@xı.com')],
      ['fullwidth', 'ｋate@example.com'],
      ['LIKE wildcard', 'k_te@example.com'],
      ['inner newline', 'kate@example.com\n@evil.example'],
    ])('refuses email as %s', async (_name, email) => {
      const response = await signIn('oidc', { sub: 'x', email, email_verified: true });

      expect(await whoami(response)).toBeUndefined();
    });

    it("refuses a code replayed in another browser's flow when the provider checks PKCE", async () => {
      const person = { sub: 'kate', email: 'kate@example.com', email_verified: true };
      const victim = await begin('oidc', person);
      const attacker = await begin('oidc', { ...person, email: 'mallory@example.com' });

      expect(await whoami(await finish({ ...attacker, code: victim.code }))).toBeUndefined();
    });

    it('refuses a state from one method at another method, or with another cookie', async () => {
      const person = { sub: 'kate', email: 'kate@example.com', email_verified: true };
      const oidc = await begin('oidc', person);
      const okta = await begin('okta', person);

      const crossed = await finish({
        ...oidc,
        redirectUri: oidc.redirectUri.replace('/oidc/', '/okta/'),
      });

      expect(crossed.status).toBe(400);
      expect(session(crossed)).toBeUndefined();

      const stolen = await finish({ ...okta, cookie: oidc.cookie });

      expect(stolen.status).toBe(400);
    });

    it('refuses a second use of the same state', async () => {
      const flow = await begin('oidc', {
        sub: 'kate',
        email: 'kate@example.com',
        email_verified: true,
      });

      expect((await finish(flow)).status).toBe(200);
      expect((await finish(flow)).status).toBe(400);
    });

    it.each([
      '//evil.example',
      '/\\evil.example',
      'https://evil.example',
      '/x/..//evil.example',
      'javascript:alert(1)',
      '\\\\evil.example',
      '/\t/evil.example',
      '/.//evil.example',
    ])('refuses to start with returnTo=%s', async (returnTo) => {
      const started = await request(
        `/api/users/sign-in/oidc?returnTo=${encodeURIComponent(returnTo)}`,
      );

      expect(started.status).toBe(400);
    });

    it.each(['/%09/evil.example', 'http:evil.example'])(
      'continues on this origin for returnTo=%s',
      async (returnTo) => {
        const response = await finish(
          await begin(
            'oidc',
            { sub: 'kate', email: 'kate@example.com', email_verified: true },
            `?returnTo=${encodeURIComponent(returnTo)}`,
          ),
        );

        const page = await response.text();
        const target = page.match(/url=([^"]+)"/i)?.[1] ?? '';

        expect(target.startsWith('/') && !target.startsWith('//'), page).toBe(true);
        expect(new URL(target.replaceAll('&amp;', '&'), baseURL).origin).toBe(baseURL);
      },
    );

    it('answers a failed callback without naming the code, token or secret', async () => {
      tokenExtras = { access_token: '' };

      const flow = await begin('oidc', { sub: 'k', email: 'kate@example.com' });
      const response = await finish(flow);
      const body = await response.text();

      expect(response.status).toBe(400);
      expect(body).not.toContain(flow.code);
      expect(body).not.toContain(CLIENT_SECRET);
    });
  });
});

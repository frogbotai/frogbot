import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { samlPlugin } from '@frogbotai/plugin-saml';
import { twoFactorPlugin } from '@frogbotai/plugin-two-factor';
import { buildConfig } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestDatabaseAdapter } from '../__helpers/shared/db/getTestDatabaseAdapter.js';
import { createTestKey, encode, IDP_ENTITY_ID, signedResponse, type TestKey } from './idp.js';

const baseURL = 'http://localhost:3000';
const ssoUrl = 'https://idp.test/sso';
const okta = `${baseURL}/api/users/saml/okta`;
const members = `${baseURL}/api/members/saml/corp`;

type StoredUser = {
  id: string | number;
  email: string;
  samlSubjects?: { provider: string; subject: string }[];
};

describe(`SAML sign-in [${process.env.FROGBOT_DATABASE || 'sqlite'}]`, () => {
  let frogbot: Awaited<ReturnType<FrogBot['init']>>;
  let databaseDir: string;
  let key: TestKey;

  const request = (url: string, init: RequestInit = {}) =>
    frogbot.handleRequest(new Request(new URL(url, baseURL), { ...init, redirect: 'manual' }));

  const cookieOf = (response: Response, prefix: string) =>
    response.headers
      .getSetCookie()
      .find((value) => value.startsWith(prefix) && !/Max-Age=0/.test(value))
      ?.split(';')[0];

  const usersWith = async (collection: string, email: string) =>
    (
      await frogbot.find({
        collection,
        where: { email: { equals: email } },
        overrideAccess: true,
        showHiddenFields: true,
      })
    ).docs as StoredUser[];

  async function start(base = okta, returnTo?: string) {
    const response = await request(
      returnTo ? `${base}?returnTo=${encodeURIComponent(returnTo)}` : base,
    );

    const location = new URL(response.headers.get('location') ?? 'about:blank');
    const authnRequest = inflateRawSync(
      Buffer.from(location.searchParams.get('SAMLRequest') ?? '', 'base64'),
    ).toString('utf8');

    return {
      response,
      location,
      authnRequest,
      relayState: location.searchParams.get('RelayState') ?? '',
      requestId: /ID="([^"]+)"/.exec(authnRequest)?.[1] ?? '',
      cookie: cookieOf(response, 'frogbot-saml-') ?? '',
    };
  }

  const post = (base: string, body: Record<string, string>, headers: Record<string, string> = {}) =>
    request(`${base}/acs`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams(body).toString(),
    });

  async function signIn({
    base = okta,
    email = 'ada@example.com',
    uid = 'uid-ada',
    returnTo,
  }: { base?: string; email?: string; uid?: string; returnTo?: string } = {}) {
    const flow = await start(base, returnTo);
    const acs = await post(base, {
      SAMLResponse: encode(
        signedResponse({
          key,
          acs: `${base}/acs`,
          audience: `${base}/metadata`,
          requestId: flow.requestId,
          assertion: { nameID: email, attributes: { uid, mail: email } },
        }),
      ),
      RelayState: flow.relayState,
    });

    const finish = acs.headers.get('location') ?? '';
    const done = await request(finish, { headers: { cookie: flow.cookie } });

    return { flow, acs, finish, done };
  }

  beforeAll(async () => {
    key = createTestKey();
    databaseDir = await mkdtemp(join(tmpdir(), 'frogbot-test-saml-'));

    const idp = { entityId: IDP_ENTITY_ID, ssoUrl, certificates: [key.certificate] };
    const config = await buildConfig({
      secret: 'saml-test-secret',
      serverURL: baseURL,
      db: await getTestDatabaseAdapter({
        sqlite: sqliteAdapter({ client: { url: `file:${join(databaseDir, 'saml.db')}` } }),
      }),
      admin: { user: 'users', importMap: { autoGenerate: false } },
      typescript: { autoGenerate: false },
      collections: [
        {
          slug: 'users',
          access: { create: () => true, update: () => true, read: () => true },
          auth: true,
          fields: [{ name: 'role', type: 'text' }],
        },
        {
          slug: 'members',
          access: { create: () => true },
          auth: { disableLocalStrategy: { enableFields: true } },
          fields: [],
        },
      ],
      plugins: [
        samlPlugin({
          collection: 'users',
          slug: 'okta',
          label: 'Okta',
          idp,
          email: { from: 'nameID' },
          subject: { attribute: 'uid' },
        }),
        samlPlugin({
          collection: 'members',
          slug: 'corp',
          label: 'Corp',
          idp,
          email: { attribute: 'mail' },
        }),
        twoFactorPlugin({ collection: 'users', require: ({ user }) => user.role === 'admin' }),
      ],
    });

    frogbot = await new FrogBot().init({ config, disableOnInit: true });
  });

  afterAll(async () => {
    await frogbot?.destroy();
    if (databaseDir) await rm(databaseDir, { recursive: true, force: true });
  });

  it('serves SP metadata with the entity ID and ACS URL', async () => {
    const response = await request(`${okta}/metadata`);
    const xml = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/samlmetadata+xml');
    expect(xml).toContain(`entityID="${okta}/metadata"`);
    expect(xml).toContain(`Location="${okta}/acs"`);
  });

  it('starts with a Redirect-binding AuthnRequest, an opaque RelayState and a Lax flow cookie', async () => {
    const flow = await start();
    const setCookie = flow.response.headers.getSetCookie()[0];

    expect(flow.response.status).toBe(303);
    expect(flow.location.origin + flow.location.pathname).toBe(ssoUrl);
    expect(flow.relayState).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(flow.requestId).toBe(`_${flow.relayState}`);
    expect(flow.authnRequest).toContain(`AssertionConsumerServiceURL="${okta}/acs"`);
    expect(setCookie).toMatch(new RegExp(`^frogbot-saml-${flow.relayState}=`));
    expect(setCookie).toContain('HttpOnly; SameSite=Lax');
    expect(flow.response.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses a returnTo on another origin', async () => {
    const response = await request(`${okta}?returnTo=${encodeURIComponent('https://evil.test/')}`);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'saml.flow' });
  });

  it('refuses a malformed returnTo with saml.flow', async () => {
    const response = await request(`${okta}?returnTo=${encodeURIComponent('http://[')}`);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'saml.flow' });
  });

  it('signs in through start, ACS, 303 and finish, creating the user and pinning the subject', async () => {
    const { acs, finish, done } = await signIn({ returnTo: '/admin/account' });

    expect(acs.status).toBe(303);
    expect(finish).toMatch(new RegExp(`^${okta}/finish\\?id=[A-Za-z0-9_-]{43}$`));
    expect(acs.headers.getSetCookie()).toEqual([]);
    expect(acs.headers.get('referrer-policy')).toBe('no-referrer');
    expect(done.status).toBe(200);
    expect(await done.text()).toContain('url=/admin/account');
    expect(cookieOf(done, 'frogbot-token=')).toBeDefined();
    expect(
      done.headers.getSetCookie().some((value) => /^frogbot-saml-.*Max-Age=0/.test(value)),
    ).toBe(true);
    expect((await usersWith('users', 'ada@example.com'))[0].samlSubjects).toEqual([
      expect.objectContaining({ provider: 'okta', subject: 'uid-ada' }),
    ]);
  });

  it('creates no user and sets no cookie on the ACS POST', async () => {
    const flow = await start();
    const acs = await post(okta, {
      SAMLResponse: encode(
        signedResponse({
          key,
          acs: `${okta}/acs`,
          audience: `${okta}/metadata`,
          requestId: flow.requestId,
          assertion: { nameID: 'post-only@example.com', attributes: { uid: 'uid-post' } },
        }),
      ),
      RelayState: flow.relayState,
    });

    expect(acs.status).toBe(303);
    expect(acs.headers.getSetCookie()).toEqual([]);
    expect(await usersWith('users', 'post-only@example.com')).toEqual([]);
  });

  it('refuses the finish link without the flow cookie, and the link is then spent', async () => {
    const flow = await start();
    const acs = await post(okta, {
      SAMLResponse: encode(
        signedResponse({
          key,
          acs: `${okta}/acs`,
          audience: `${okta}/metadata`,
          requestId: flow.requestId,
          assertion: { nameID: 'other-browser@example.com', attributes: { uid: 'uid-other' } },
        }),
      ),
      RelayState: flow.relayState,
    });

    const finish = acs.headers.get('location')!;
    const bare = await request(finish);
    const retried = await request(finish, { headers: { cookie: flow.cookie } });

    expect(bare.status).toBe(400);
    expect(await bare.json()).toMatchObject({ code: 'saml.flow' });
    expect(bare.headers.getSetCookie().some((value) => /Max-Age=0/.test(value))).toBe(true);
    expect(retried.status).toBe(400);
    expect(await usersWith('users', 'other-browser@example.com')).toEqual([]);
  });

  it('signs in once when one finish link is opened three times at once', async () => {
    const flow = await start();
    const acs = await post(okta, {
      SAMLResponse: encode(
        signedResponse({
          key,
          acs: `${okta}/acs`,
          audience: `${okta}/metadata`,
          requestId: flow.requestId,
          assertion: { nameID: 'race@example.com', attributes: { uid: 'uid-race' } },
        }),
      ),
      RelayState: flow.relayState,
    });

    const finish = acs.headers.get('location')!;
    const results = await Promise.all(
      [1, 2, 3].map(() => request(finish, { headers: { cookie: flow.cookie } })),
    );

    expect(results.map(({ status }) => status).sort()).toEqual([200, 400, 400]);
  });

  it('refuses the finish link with another flow cookie value', async () => {
    const flow = await start();
    const name = flow.cookie.split('=')[0];
    const acs = await post(okta, {
      SAMLResponse: encode(
        signedResponse({
          key,
          acs: `${okta}/acs`,
          audience: `${okta}/metadata`,
          requestId: flow.requestId,
          assertion: { nameID: 'forged-cookie@example.com', attributes: { uid: 'uid-forged' } },
        }),
      ),
      RelayState: flow.relayState,
    });

    const done = await request(acs.headers.get('location')!, {
      headers: { cookie: `${name}=${'A'.repeat(43)}` },
    });

    expect(done.status).toBe(400);
    expect(await usersWith('users', 'forged-cookie@example.com')).toEqual([]);
  });

  it('refuses a RelayState that names another flow', async () => {
    const victim = await start();
    const attacker = await start();
    const acs = await post(okta, {
      SAMLResponse: encode(
        signedResponse({
          key,
          acs: `${okta}/acs`,
          audience: `${okta}/metadata`,
          requestId: attacker.requestId,
          assertion: { attributes: { uid: 'uid-ada' } },
        }),
      ),
      RelayState: victim.relayState,
    });

    expect(acs.status).toBe(400);
    expect(await acs.json()).toMatchObject({ code: 'saml.flow' });
  });

  it('restarts an unsolicited response as SP-initiated sign-in', async () => {
    const acs = await post(okta, {
      SAMLResponse: encode(
        signedResponse({
          key,
          acs: `${okta}/acs`,
          audience: `${okta}/metadata`,
          requestId: '',
          assertion: {
            nameID: 'tile@example.com',
            inResponseTo: null,
            attributes: { uid: 'uid-tile' },
          },
          response: { inResponseTo: null },
        }),
      ),
    });

    expect(acs.status).toBe(303);
    expect(acs.headers.get('location')).toBe(okta);
    expect(await usersWith('users', 'tile@example.com')).toEqual([]);
  });

  it('answers 413 above 256 KB before parsing', async () => {
    const response = await post(okta, { SAMLResponse: 'A'.repeat(300 * 1024) });

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: 'saml.body-too-large' });
  });

  it('answers 415 to anything but a form, and takes a charset parameter', async () => {
    const json = await request(`${okta}/acs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });

    const charset = await post(
      okta,
      { SAMLResponse: 'AAAA' },
      {
        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      },
    );

    expect(json.status).toBe(415);
    expect(charset.status).toBe(400);
  });

  it('sends a browser back to the admin login with a fixed error code', async () => {
    const response = await post(okta, { SAMLResponse: 'AAAA' }, { accept: 'text/html' });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/login?error=failed');
  });

  it('shows a browser a plain page for a collection the admin does not use', async () => {
    const response = await post(members, { SAMLResponse: 'AAAA' }, { accept: 'text/html' });
    const html = await response.text();

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(html).not.toContain('saml.response');
  });

  it('sends a user who needs two-factor to the code step with no session', async () => {
    await frogbot.create({
      collection: 'users',
      data: { email: 'admin@example.com', password: 'two-factor-test-password', role: 'admin' },
      overrideAccess: true,
    });

    const { done } = await signIn({ email: 'admin@example.com', uid: 'uid-admin' });

    expect(done.status).toBe(303);
    expect(done.headers.get('location')).toContain('/api/users/two-factor');
    expect(cookieOf(done, 'frogbot-token=')).toBeUndefined();
  });

  it('refuses a pinned user signing in with another subject', async () => {
    await signIn({ email: 'pinned@example.com', uid: 'uid-pinned' });

    const { done } = await signIn({ email: 'pinned@example.com', uid: 'uid-someone-else' });

    expect(done.status).toBe(403);
    expect(await done.json()).toMatchObject({ code: 'saml.subject-mismatch' });
    expect(cookieOf(done, 'frogbot-token=')).toBeUndefined();
  });

  it('refuses a subject another user holds, before creating anyone', async () => {
    await signIn({ email: 'holder@example.com', uid: 'uid-held' });

    const { done } = await signIn({ email: 'renamed@example.com', uid: 'uid-held' });

    expect(done.status).toBe(403);
    expect(await usersWith('users', 'renamed@example.com')).toEqual([]);
  });

  it('keeps samlSubjects out of reach of the REST API', async () => {
    const { done } = await signIn({ email: 'api@example.com', uid: 'uid-api' });
    const token = cookieOf(done, 'frogbot-token=')!;
    const [user] = await usersWith('users', 'api@example.com');

    await request(`${baseURL}/api/users/${user.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: token },
      body: JSON.stringify({ samlSubjects: [{ provider: 'okta', subject: 'uid-hijack' }] }),
    });

    expect((await usersWith('users', 'api@example.com'))[0].samlSubjects).toEqual([
      expect.objectContaining({ subject: 'uid-api' }),
    ]);
  });

  it('signs in to a SAML-only collection that refuses a password login', async () => {
    const { done } = await signIn({ base: members, email: 'member@example.com' });
    const login = await request(`${baseURL}/api/members/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'member@example.com', password: 'anything-at-all' }),
    });

    expect(done.status).toBe(200);
    expect(cookieOf(done, 'frogbot-token=')).toBeDefined();
    expect(login.status).toBeGreaterThanOrEqual(400);
  });
});

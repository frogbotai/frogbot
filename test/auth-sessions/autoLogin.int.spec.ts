import { createClientConfig, getLocalI18n, type Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { localSignInPath } from '../../packages/frogbot/src/auth/localSignIn.js';
import { getPayloadConfig } from '../../packages/frogbot/src/config/getPayloadConfig.js';
import type { FrogBot } from '../../packages/frogbot/src/frogbot.js';
import { getFrogBotPayload } from '../../packages/frogbot/src/frogbot.js';
import { continuedTo } from '../__helpers/shared/continuedTo.js';
import {
  boot,
  config,
  DB,
  first,
  LOCAL,
  me,
  request,
  signInPath,
  tokenCookie,
  useLocalSignIn,
} from './localSignIn.js';

useLocalSignIn();

describe(`local sign-in [${DB}]`, () => {
  let frogbot: FrogBot;
  let payload: Payload;

  beforeAll(async () => {
    frogbot = await boot('default', {});
    payload = getFrogBotPayload(frogbot);
  });

  afterAll(async () => {
    await frogbot?.destroy();
  });

  it('sends the login view to local sign-in, which signs in the first user with a session cookie', async () => {
    const path = await localSignInPath({
      payload,
      headers: new Headers(LOCAL),
      redirect: '/collections/editors',
    });

    expect(path).toBe(`${signInPath}?redirect=%2Fcollections%2Feditors`);

    const response = await request(frogbot, path!);

    expect(await continuedTo(response)).toBe('/collections/editors');
    expect(await me(frogbot, tokenCookie(response))).toMatchObject({ email: first });
  });

  it('after signing out, the login view shows the form instead of signing back in', async () => {
    const cookie = tokenCookie(await request(frogbot, signInPath));
    const signedOut = await request(frogbot, '/api/editors/logout', {
      method: 'POST',
      headers: { cookie: cookie! },
    });

    expect(signedOut.status).toBe(200);

    const marker = signedOut.headers
      .getSetCookie()
      .find((value) => value.startsWith('frogbot-signed-out='));

    expect(marker).toBe('frogbot-signed-out=1; Path=/; HttpOnly; SameSite=Lax');
    expect(await me(frogbot, cookie)).toBeNull();

    const headers = new Headers({ ...LOCAL, cookie: 'frogbot-signed-out=1' });

    expect(await localSignInPath({ payload, headers, redirect: '/' })).toBeUndefined();
  });

  it('leaves requests without a session anonymous', async () => {
    expect(await me(frogbot)).toBeNull();
    expect((await frogbot.auth({ headers: new Headers(LOCAL) })).user).toBeNull();

    const clientConfig = createClientConfig({
      config: payload.config,
      i18n: await getLocalI18n({ config: payload.config, language: 'en' }),
      importMap: {},
      user: true,
    });

    expect(clientConfig.admin).toMatchObject({ autoLogin: false, autoRefresh: true });
  });

  it.each([
    ['frogbot start or --autostart', '0'],
    ['a server the CLI did not start', undefined],
  ])('is off for %s', async (_name, mark) => {
    vi.stubEnv('FROGBOT_LOCAL_SIGN_IN', mark);

    expect(await localSignInPath({ payload, headers: new Headers(LOCAL) })).toBeUndefined();
    expect((await request(frogbot, signInPath)).status).toBe(404);
  });

  it('refuses requests through a tunnel or reverse proxy', async () => {
    const proxied = { 'x-forwarded-for': '203.0.113.9' };

    expect(
      await localSignInPath({ payload, headers: new Headers({ ...LOCAL, ...proxied }) }),
    ).toBeUndefined();

    const response = await request(frogbot, signInPath, { headers: proxied });

    expect(response.status).toBe(404);
    expect(tokenCookie(response)).toBeUndefined();
  });

  it('is off when `admin.autoLogin` is unset', async () => {
    const built = await getPayloadConfig(await config('unset'));

    expect(built.admin.components?.beforeLogin ?? []).not.toContain(
      '@frogbotai/ui/admin/rsc#LocalSignIn',
    );
    expect(
      await localSignInPath({ payload: { config: built } as Payload, headers: new Headers(LOCAL) }),
    ).toBeUndefined();
  });

  it('`admin.autoLogin: false` turns it off and leaves the login view alone', async () => {
    const built = await getPayloadConfig(await config('off', false));

    expect(built.admin.components?.beforeLogin ?? []).not.toContain(
      '@frogbotai/ui/admin/rsc#LocalSignIn',
    );
    expect(
      await localSignInPath({ payload: { config: built } as Payload, headers: new Headers(LOCAL) }),
    ).toBeUndefined();
  });
});

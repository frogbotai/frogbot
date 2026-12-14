import { type Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { localSignInPath } from '../../packages/frogbot/src/auth/localSignIn.js';
import { getPayloadConfig } from '../../packages/frogbot/src/config/getPayloadConfig.js';
import type { FrogBot } from '../../packages/frogbot/src/frogbot.js';
import { getFrogBotPayload } from '../../packages/frogbot/src/frogbot.js';
import {
  boot,
  config,
  DB,
  LOCAL,
  named,
  request,
  signInPath,
  tokenCookie,
  useLocalSignIn,
} from './localSignIn.js';

useLocalSignIn();

const appSession = {
  disableLocalStrategy: true as const,
  strategies: [{ name: 'app-session', authenticate: () => Promise.resolve({ user: null }) }],
};

describe(`local sign-in for an admin collection without the local strategy [${DB}]`, () => {
  let frogbot: FrogBot;
  let payload: Payload;

  beforeAll(async () => {
    frogbot = await boot('strategy-off', { email: named }, appSession);
    payload = getFrogBotPayload(frogbot);
  });

  afterAll(async () => {
    await frogbot?.destroy();
  });

  it('leaves the login view alone, even with admin.autoLogin.email', async () => {
    expect(
      await localSignInPath({ payload, headers: new Headers(LOCAL), redirect: '/' }),
    ).toBeUndefined();
  });

  it(`answers ${signInPath} with not found and sets no cookie`, async () => {
    const response = await request(frogbot, `${signInPath}?redirect=%2F`);

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ errors: [{ code: 'route.not-found' }] });
    expect(tokenCookie(response)).toBeUndefined();
  });

  it('leaves the login view alone with admin.autoLogin: {}', async () => {
    const built = await getPayloadConfig(await config('strategy-off-first', {}, appSession));

    expect(
      await localSignInPath({ payload: { config: built } as Payload, headers: new Headers(LOCAL) }),
    ).toBeUndefined();
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FrogBot } from '../../packages/frogbot/src/frogbot.js';
import {
  boot,
  DB,
  me,
  named,
  request,
  signInPath,
  tokenCookie,
  useLocalSignIn,
} from './localSignIn.js';

useLocalSignIn();

describe(`local sign-in with admin.autoLogin.email [${DB}]`, () => {
  let frogbot: FrogBot;

  beforeAll(async () => {
    frogbot = await boot('named', { email: named });
  });

  afterAll(async () => {
    await frogbot?.destroy();
  });

  it('signs in as the named user, not the first', async () => {
    const response = await request(frogbot, `${signInPath}?redirect=%2F`);

    expect(await me(frogbot, tokenCookie(response))).toMatchObject({ email: named });
  });
});

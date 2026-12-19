import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { FrogBot } from '../../packages/frogbot/src/frogbot.js';
import { definePiece } from '../../packages/frogbot/src/pieces/definePiece.js';
import { continuedTo } from '../__helpers/shared/continuedTo.js';
import {
  boot,
  DB,
  first,
  me,
  request,
  signInPath,
  tokenCookie,
  useLocalSignIn,
} from './localSignIn.js';

useLocalSignIn();

const identity = definePiece({
  slug: 'identity',
  label: 'Identity',
  auth: z.object({ accessToken: z.string() }),
  client: ({ auth }: { auth: unknown }) => auth,
  oauth: {
    authorizationUrl: 'https://identity.example.com/authorize',
    tokenUrl: 'https://identity.example.com/token',
    scopes: { catalog: { email: 'email' }, defaults: ['email'] },
    account: () => Promise.resolve({ id: 'identity', label: 'Identity', email: first }),
  },
  actions: [],
})({ oauth: { clientId: 'client', clientSecret: 'secret' } });

describe(`local sign-in for a sign-in collection without the local strategy [${DB}]`, () => {
  let frogbot: FrogBot;

  beforeAll(async () => {
    frogbot = await boot(
      'strategy-off-sign-in',
      {},
      { disableLocalStrategy: { enableFields: true }, signIn: [identity] },
    );
  });

  afterAll(async () => {
    await frogbot?.destroy();
  });

  it('still signs in through its sign-in sessions', async () => {
    const response = await request(frogbot, `${signInPath}?redirect=%2Fcollections%2Feditors`);

    expect(await continuedTo(response)).toBe('/collections/editors');
    expect(await me(frogbot, tokenCookie(response))).toMatchObject({ email: first });
  });
});

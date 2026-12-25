import { addDataAndFileToRequest, type Endpoint } from 'frogbot';
import { registerFirstUserOperation } from 'payload';

import {
  invalidReturnTo,
  payloadAuth,
  readUser,
  routes,
  safeReturnTo,
  type TwoFactorContext,
  writeUser,
} from './context.js';
import {
  credentials,
  pendingResponse,
  signedInResponse,
  startPending,
  twoFactorStep,
} from './login.js';

/**
 * `POST /first-register`, Payload's handler except for a first user that `require` covers: the
 * user is created, the session it started is removed, and the answer is the `202` that sends
 * them to setup, with no token. A body `returnTo` makes the setup page continue there.
 */
export const createFirstRegisterEndpoint = (ctx: TwoFactorContext): Endpoint => ({
  path: '/first-register',
  method: 'post',
  custom: { 'plugin-two-factor': true },
  handler: async (req) => {
    await addDataAndFileToRequest(req);

    const { req: payloadReq, collection } = payloadAuth(req, ctx.slug);
    const { returnTo: requested, ...data } = (req.data ?? {}) as Record<string, unknown>;
    const { origin, base } = routes(req, ctx.slug);
    const returnTo = typeof requested === 'string' ? safeReturnTo(requested, origin) : undefined;

    if (returnTo === null) return invalidReturnTo(req);

    req.context.twoFactorFirstUser = true;

    const result = await registerFirstUserOperation({
      collection,
      data: { ...data, ...credentials(collection, data) },
      req: payloadReq,
    }).finally(() => {
      delete req.context.twoFactorFirstUser;
    });

    const id = result.user?.id;
    const user = id === undefined ? null : await readUser(req, ctx.slug, id);
    const mode = user ? await twoFactorStep(req, ctx, user) : null;

    if (user && mode) {
      await writeUser({ req, slug: ctx.slug, id: user.id, data: {}, sessions: 'all' });

      const cookie = await startPending({
        req,
        ctx,
        userId: user.id,
        method: 'password',
        mode,
        returnTo,
      });

      return pendingResponse({ req, mode, url: base, cookie });
    }

    return signedInResponse({
      req,
      collection,
      token: result.token!,
      body: {
        exp: result.exp,
        message: req.t('authentication:successfullyRegisteredFirstUser'),
        token: result.token,
        user: result.user,
      },
    });
  },
});

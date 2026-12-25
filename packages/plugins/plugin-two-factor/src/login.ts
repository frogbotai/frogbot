import {
  addDataAndFileToRequest,
  type CollectionAfterOperationHook,
  type CollectionBeforeLoginHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeSignInHook,
  type Endpoint,
  FrogBotError,
  type FrogBotRequest,
  headersWithCors,
} from 'frogbot';
import { type Collection, loginOperation, resetPasswordOperation } from 'payload';
import { generatePayloadCookie } from 'payload/shared';

import {
  hasTwoFactor,
  invalidReturnTo,
  noStore,
  passedKey,
  payloadAuth,
  readUser,
  routes,
  safeReturnTo,
  type TwoFactorContext,
  type TwoFactorUser,
  writeUser,
} from './context.js';
import { twoFactorError } from './errors.js';
import { createPending } from './pending.js';
import { createTOTPSecret } from './totp.js';

/** Thrown by the plugin's `beforeLogin` gate for a user who must enter a code or set up two-factor sign-in first. */
export class TwoFactorRequired extends FrogBotError<'two-factor.sign-in-required'> {
  readonly userId: string | number;
  readonly mode: 'code' | 'setup';

  constructor(userId: string | number, mode: 'code' | 'setup') {
    super('two-factor.sign-in-required', twoFactorError.definitions['two-factor.sign-in-required']);
    this.userId = userId;
    this.mode = mode;
  }
}

/** `'code'` for a user with two-factor sign-in on, `'setup'` for one `require` covers who has none, otherwise `null`. */
export async function twoFactorStep(
  req: FrogBotRequest,
  ctx: TwoFactorContext,
  user: TwoFactorUser,
): Promise<'code' | 'setup' | null> {
  if (hasTwoFactor(user)) return 'code';

  return (await ctx.options.require({ req, user })) ? 'setup' : null;
}

export async function startPending({
  req,
  ctx,
  userId,
  method,
  mode,
  returnTo,
}: {
  req: FrogBotRequest;
  ctx: TwoFactorContext;
  userId: string | number;
  method: string;
  mode: 'code' | 'setup';
  returnTo?: string;
}): Promise<string> {
  const secret =
    mode === 'setup'
      ? await req.frogbot.config.connections.encryption.encrypt(createTOTPSecret())
      : undefined;

  return createPending({
    req,
    slug: ctx.slug,
    pending: {
      userId,
      method,
      mode,
      response: returnTo === undefined ? 'json' : 'page',
      returnTo,
      secret,
    },
  });
}

/** Pauses a provider sign-in for a code or setup and redirects to the two-factor page. */
export const createBeforeSignIn =
  (ctx: TwoFactorContext): CollectionBeforeSignInHook =>
  async ({ req, user, method, returnTo }) => {
    const mode = await twoFactorStep(req, ctx, user as TwoFactorUser);
    if (!mode) return;

    const cookie = await startPending({ req, ctx, userId: user.id, method, mode, returnTo });

    return new Response(null, {
      status: 303,
      headers: noStore({ location: routes(req, ctx.slug).base, 'set-cookie': cookie }),
    });
  };

/**
 * Refuses a login that would skip the code: password login through any path other than the
 * plugin's `/login`, which turns the refusal into a pending sign-in, and a sign-in another
 * `beforeSignIn` hook resumed with `finishSignIn`. Only the plugin's own finish after a code or
 * setup, a password reset and the plugin's first-register pass.
 */
export const createBeforeLogin =
  (ctx: TwoFactorContext): CollectionBeforeLoginHook =>
  async ({ req, user }) => {
    const id = user.id as string | number;
    if (req.context.twoFactorPassed === passedKey(ctx.slug, id)) return;
    if (req.context.twoFactorFirstUser) return;

    const reset = req.context.twoFactorReset;
    if (reset !== undefined) {
      delete req.context.twoFactorReset;
      if ((await readUser(req, ctx.slug, id))?.resetPasswordToken === reset) return;
    }

    const mode = await twoFactorStep(req, ctx, user as TwoFactorUser);
    if (mode) throw new TwoFactorRequired(id, mode);
  };

/** Lets every reset-password path, REST, GraphQL and the Local API, save the new password past the `beforeLogin` gate, for the one user whose reset token it carries. */
export const beforeOperation: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  const data = 'data' in args ? (args.data as { token?: unknown } | undefined) : undefined;
  if (operation === 'resetPassword' && typeof data?.token === 'string' && data.token) {
    req.context.twoFactorReset = data.token;
  }

  return args;
};

/** After a password reset, a user who has two-factor sign-in on or must have it gets no token, and every session they had ends. */
export const createAfterOperation =
  (ctx: TwoFactorContext): CollectionAfterOperationHook =>
  async ({ operation, req, result }) => {
    if (operation !== 'resetPassword' || !req) return result;

    delete req.context.twoFactorReset;

    const id = (result as { user?: { id?: string | number } }).user?.id;
    const user = id === undefined ? null : await readUser(req, ctx.slug, id);
    if (!user || !(await twoFactorStep(req, ctx, user))) return result;

    await writeUser({ req, slug: ctx.slug, id: user.id, data: {}, sessions: 'all' });

    const { token: _token, ...rest } = result as { token?: string };

    return rest as typeof result;
  };

export const depthOf = (req: FrogBotRequest) => {
  const depth = req.searchParams.get('depth');

  return depth !== null && !Number.isNaN(parseFloat(depth)) ? Number(depth) : undefined;
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The email and password in a request body, plus the username when `loginWithUsername` is set. */
export function credentials(collection: Collection, data: Record<string, unknown>) {
  return {
    email: text(data.email),
    password: text(data.password),
    ...(collection.config.auth.loginWithUsername && { username: text(data.username) }),
  };
}

/** The answer to a finished sign-in, as Payload sends it: `body` and the session cookie. */
export function signedInResponse({
  req,
  collection,
  token,
  body,
}: {
  req: FrogBotRequest;
  collection: Collection;
  token: string;
  body: Record<string, unknown>;
}): Response {
  const cookie = generatePayloadCookie({
    collectionAuthConfig: collection.config.auth,
    cookiePrefix: req.frogbot.config.cookiePrefix,
    token,
  });

  return Response.json(body, {
    headers: headersWithCors({ headers: new Headers({ 'Set-Cookie': cookie }), req }),
  });
}

/** The `202` answer that sends a password sign-in to the code or setup page, with the pending cookie and no token. */
export function pendingResponse({
  req,
  mode,
  url,
  cookie,
}: {
  req: FrogBotRequest;
  mode: 'code' | 'setup';
  url: string;
  cookie: string;
}): Response {
  return Response.json(
    {
      message:
        mode === 'code'
          ? 'Enter the code from your authenticator app.'
          : 'Set up two-factor sign-in to continue.',
      twoFactor: mode,
      url,
    },
    {
      status: 202,
      headers: headersWithCors({ headers: noStore({ 'set-cookie': cookie }), req }),
    },
  );
}

/**
 * `POST /login`, Payload's handler plus the code step: a user who needs a code or setup gets
 * `202 { message, twoFactor, url }` and the pending cookie, with no token and no session. A body
 * `returnTo` makes the code page continue there; without it the code step answers in JSON.
 */
export const createLoginEndpoint = (ctx: TwoFactorContext): Endpoint => ({
  path: '/login',
  method: 'post',
  custom: { 'plugin-two-factor': true },
  handler: async (req) => {
    await addDataAndFileToRequest(req);

    const { req: payloadReq, collection } = payloadAuth(req, ctx.slug);
    const data = (req.data ?? {}) as Record<string, unknown>;
    const { origin, base } = routes(req, ctx.slug);
    const returnTo =
      typeof data.returnTo === 'string' ? safeReturnTo(data.returnTo, origin) : undefined;

    if (returnTo === null) return invalidReturnTo(req);

    try {
      const result = await loginOperation({
        collection,
        data: credentials(collection, data),
        depth: depthOf(req),
        req: payloadReq,
      });

      const token = result.token!;

      if (collection.config.auth.removeTokenFromResponses) {
        delete result.refreshToken;
        delete result.token;
      }

      return signedInResponse({
        req,
        collection,
        token,
        body: { message: req.t('authentication:passed'), ...result },
      });
    } catch (error) {
      if (!(error instanceof TwoFactorRequired)) throw error;

      const cookie = await startPending({
        req,
        ctx,
        userId: error.userId,
        method: 'password',
        mode: error.mode,
        returnTo,
      });

      return pendingResponse({ req, mode: error.mode, url: base, cookie });
    }
  },
});

/**
 * `POST /reset-password`, Payload's handler except for a user who has two-factor sign-in on or
 * must have it: the password is saved and every session ends, and the answer is
 * `{ message, twoFactor: 'signIn' }` with no token and no cookie.
 */
export const createResetPasswordEndpoint = (ctx: TwoFactorContext): Endpoint => ({
  path: '/reset-password',
  method: 'post',
  custom: { 'plugin-two-factor': true },
  handler: async (req) => {
    await addDataAndFileToRequest(req);

    const { req: payloadReq, collection } = payloadAuth(req, ctx.slug);
    const data = (req.data ?? {}) as Record<string, unknown>;

    const result = await resetPasswordOperation({
      collection,
      data: { password: text(data.password), token: text(data.token) },
      depth: depthOf(req),
      req: payloadReq,
    });

    const { token } = result;

    if (!token) {
      return Response.json(
        { message: req.t('authentication:passwordResetSuccessfully'), twoFactor: 'signIn' },
        { headers: headersWithCors({ headers: noStore(), req }) },
      );
    }

    if (collection.config.auth.removeTokenFromResponses) delete result.token;

    return signedInResponse({
      req,
      collection,
      token,
      body: { message: req.t('authentication:passwordResetSuccessfully'), ...result },
    });
  },
});

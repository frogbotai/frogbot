import {
  type AuthenticatedUser,
  AuthenticationError,
  checkLoginPermission,
  commitTransaction,
  getFieldsToSign,
  initTransaction,
  jwtSign,
  killTransaction,
  type Payload,
  type SanitizedCollectionConfig,
  type SanitizedConfig,
  UnverifiedEmail,
  type User,
  type Where,
} from 'payload';
import {
  addSessionToUser,
  generatePayloadCookie,
  getSafeRedirect,
  parseCookies,
} from 'payload/shared';

import type { Endpoint } from '../endpoints/types.js';
import { frogbotError } from '../errors/catalog.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { LOCAL_SIGN_IN_ENV } from './localSignInEnv.js';
import { continueLook, continuePage } from './signIn/continuePage.js';
import { finishSignIn } from './signIn/finish.js';
import { isSignInCollection } from './signIn/isSignInCollection.js';

/** `admin.autoLogin` as FrogBot keeps it, in the root `custom` so it never reaches the browser. */
export type LocalSignInConfig = false | { email?: string; username?: string };

const LOCAL_SIGN_IN_PATH = '/frogbot/sign-in/local';

const LOOPBACK_HOST = /^(?:(?:[a-z\d-]+\.)*localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d{1,5})?$/i;

const LOOPBACK_ADDRESS = /^(?:127(?:\.\d{1,3}){3}|::1|::ffff:127(?:\.\d{1,3}){3})$/i;

function canSignInLocally(config: SanitizedConfig): boolean {
  const collection = config.collections.find(({ slug }) => slug === config.admin.user);

  return !collection?.auth?.disableLocalStrategy || isSignInCollection(collection);
}

/**
 * `admin.autoLogin` when the CLI runs this server on this computer and the admin collection can use
 * it, otherwise `false`.
 */
export function localSignInConfig(config: SanitizedConfig): LocalSignInConfig {
  if (process.env[LOCAL_SIGN_IN_ENV] !== '1' || !canSignInLocally(config)) return false;

  return (config.custom?.frogbot?.autoLogin as LocalSignInConfig | undefined) ?? false;
}

/**
 * Whether a request came straight from a browser on this computer: a loopback `Host`, no `Forwarded`,
 * and only the `X-Forwarded-For` and `X-Forwarded-Host` Next adds itself (the socket's loopback address
 * and the same `Host`). A tunnel or reverse proxy sets its own, and a page on another name that
 * resolves to this computer keeps its own `Host`.
 */
export function fromThisComputer(headers: Headers): boolean {
  const host = headers.get('host') ?? '';
  const forwardedHost = headers.get('x-forwarded-host');
  const forwardedFor = headers.get('x-forwarded-for');

  return (
    !headers.has('forwarded') &&
    LOOPBACK_HOST.test(host) &&
    (forwardedHost === null || forwardedHost === host) &&
    (forwardedFor === null || LOOPBACK_ADDRESS.test(forwardedFor.trim()))
  );
}

const signedOutCookie = (config: SanitizedConfig) => `${config.cookiePrefix}-signed-out`;

async function findLocalUser(
  payload: Payload,
  { email, username }: Exclude<LocalSignInConfig, false>,
): Promise<{ id: number | string } | undefined> {
  const where: Where | undefined = email
    ? { email: { equals: email } }
    : username
      ? { username: { equals: username } }
      : undefined;

  const { docs } = await payload.find({
    collection: payload.config.admin.user,
    where,
    sort: 'createdAt',
    limit: 1,
    depth: 0,
    overrideAccess: true,
  });

  return docs[0];
}

/**
 * Where the login view sends a visitor to be signed in, or nothing: when the CLI didn't run this
 * server, `admin.autoLogin` is `false`, the admin collection can't use it, the request isn't {@link fromThisComputer}, the browser signed
 * out, or there is no user yet.
 */
export async function localSignInPath({
  payload,
  headers,
  redirect,
}: {
  payload: Payload;
  headers: Headers;
  redirect?: unknown;
}): Promise<string | undefined> {
  const { config } = payload;
  const autoLogin = localSignInConfig(config);
  if (!autoLogin || !fromThisComputer(headers)) return undefined;
  if (parseCookies(headers).has(signedOutCookie(config))) return undefined;

  const named = Boolean(autoLogin.email || autoLogin.username);
  if (!named && !(await findLocalUser(payload, autoLogin))) return undefined;

  const to = getSafeRedirect({
    fallbackTo: config.routes.admin,
    redirectTo: typeof redirect === 'string' ? redirect : '',
  });

  return `${config.routes.api.replace(/\/+$/, '')}${LOCAL_SIGN_IN_PATH}?${new URLSearchParams({ redirect: to })}`;
}

async function issueLocalToken(req: FrogBotRequest, userId: number | string): Promise<string> {
  const payloadReq = toPayloadRequest(req);
  const { payload } = payloadReq;
  const collectionConfig = payload.collections[payload.config.admin.user].config;
  const shouldCommit = await initTransaction(payloadReq);

  try {
    const found = await payload.db.findOne<User>({
      collection: collectionConfig.slug,
      req: payloadReq,
      where: { id: { equals: userId } },
    });

    if (!found?.email) throw new AuthenticationError(payloadReq.t);

    checkLoginPermission({ req: payloadReq, user: found });
    if (collectionConfig.auth.verify && found._verified === false) {
      throw new UnverifiedEmail({ t: payloadReq.t });
    }

    const { email } = found;
    let user = {
      ...found,
      collection: collectionConfig.slug,
      _strategy: 'local-jwt',
    } as AuthenticatedUser;

    const { sid } = await addSessionToUser({ collectionConfig, payload, req: payloadReq, user });
    const fieldsToSign = getFieldsToSign({ collectionConfig, email, sid, user });

    for (const hook of collectionConfig.hooks.beforeLogin) {
      user =
        (await hook({
          collection: collectionConfig,
          context: req.context,
          req: payloadReq,
          user,
        })) || user;
    }

    const { token } = await jwtSign({
      fieldsToSign,
      secret: payload.secret,
      tokenExpiration: collectionConfig.auth.tokenExpiration,
    });

    payloadReq.user = user;

    for (const hook of collectionConfig.hooks.afterLogin) {
      user =
        (await hook({
          collection: collectionConfig,
          context: req.context,
          req: payloadReq,
          token,
          user,
        })) || user;
    }

    if (shouldCommit) await commitTransaction(payloadReq);

    return token;
  } catch (error) {
    await killTransaction(payloadReq);
    throw error;
  }
}

/**
 * Signs a browser on this computer in as the `admin.autoLogin` user, or the admin collection's first,
 * with a normal session cookie, then continues to `redirect`. A collection with sign-in methods goes
 * through `finishSignIn`, which coordinates its sessions.
 */
export const localSignInEndpoint: Endpoint = {
  method: 'get',
  path: LOCAL_SIGN_IN_PATH,
  handler: async (req) => {
    const { payload } = toPayloadRequest(req);
    const { config } = payload;
    const autoLogin = localSignInConfig(config);
    if (!autoLogin || !fromThisComputer(req.headers)) throw frogbotError('route.not-found');

    const user = await findLocalUser(payload, autoLogin);
    if (!user) throw frogbotError('auth.local-user');

    const collectionSlug = config.admin.user;
    const collection = payload.collections[collectionSlug].config;
    const returnTo = getSafeRedirect({
      fallbackTo: config.routes.admin,
      redirectTo: req.searchParams.get('redirect') ?? '',
    });

    req.context.signIn = { method: 'local' };

    if (isSignInCollection(collection)) {
      return finishSignIn({ req, collectionSlug, userId: user.id, method: 'local', returnTo });
    }

    const headers = new Headers({ 'cache-control': 'no-store' });
    const token = await issueLocalToken(req, user.id);

    headers.append(
      'set-cookie',
      generatePayloadCookie({
        collectionAuthConfig: collection.auth,
        cookiePrefix: config.cookiePrefix,
        token,
      }),
    );

    return continuePage({
      returnTo,
      look: continueLook({ config, collectionSlug, returnTo, headers: req.headers }),
      lang: req.i18n.language,
      t: req.t,
      headers,
    });
  },
};

/**
 * Makes a successful sign-out from the admin collection set a cookie that lasts until the browser
 * closes, while local sign-in is on, so the login view shows the form instead of signing the person
 * straight back in.
 */
export function markLocalSignOut(collection: SanitizedCollectionConfig, config: SanitizedConfig) {
  if (collection.slug !== config.admin.user || !collection.endpoints) return;

  collection.endpoints = collection.endpoints.map((endpoint) =>
    endpoint.method !== 'post' || endpoint.path !== '/logout'
      ? endpoint
      : {
          ...endpoint,
          handler: async (req) => {
            const response = await endpoint.handler(req);
            if (!response.ok || !localSignInConfig(config)) return response;

            const headers = new Headers(response.headers);

            headers.append(
              'set-cookie',
              `${signedOutCookie(config)}=1; Path=/; HttpOnly; SameSite=Lax`,
            );

            return new Response(response.body, {
              headers,
              status: response.status,
              statusText: response.statusText,
            });
          },
        },
  );
}

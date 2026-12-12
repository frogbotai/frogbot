import type { SanitizedConfig } from 'payload';
import { formatAdminURL } from 'payload/shared';

import { safeReturnTo } from '../../connections/oauth/state.js';
import { problemResponse } from '../../errors/afterError.js';
import { toFrogBotError } from '../../errors/toProblem.js';
import type { FrogBotRequest } from '../../types/request.js';
import { failurePage } from './continuePage.js';

/** The reasons a browser is told a sign-in failed, each with its translation key. The admin login page shows the one its `?error=` names, and nothing for any other value. */
export const SIGN_IN_FAILURES = {
  access_denied: 'frogbot:signInAccessDenied',
  sign_up_closed: 'frogbot:signInSignUpClosed',
  unverified_email: 'frogbot:signInUnverifiedEmail',
  expired: 'frogbot:signInExpired',
  failed: 'frogbot:signInFailed',
} as const;

/** A key of `SIGN_IN_FAILURES`. */
export type SignInFailure = keyof typeof SIGN_IN_FAILURES;

const failureForCode: Record<string, SignInFailure> = {
  'oauth.sign-up': 'sign_up_closed',
  'auth.unverified-email': 'unverified_email',
  'oauth.state': 'expired',
  'oauth.claims': 'access_denied',
};

/** Whether a request is a browser navigation, which renders the answer as a page. */
export const isNavigation = (headers: Headers) =>
  headers.get('sec-fetch-mode') === 'navigate' ||
  /(^|[\s,])text\/html([\s;,]|$)/i.test(headers.get('accept') ?? '');

/** The reason a browser is shown for `error`; `denied` is the provider's `error=access_denied`. */
export const signInFailure = (error: unknown, denied = false): SignInFailure =>
  denied ? 'access_denied' : (failureForCode[toFrogBotError(error).code] ?? 'failed');

const inside = (pathname: string, prefix: string) =>
  !prefix || pathname === prefix || pathname.startsWith(`${prefix}/`);

async function errorDestination({
  config,
  origin,
  reason,
  candidates,
  awaitsFirstUser,
}: {
  config: Pick<SanitizedConfig, 'admin' | 'routes'>;
  origin: string;
  reason: SignInFailure;
  candidates: (string | undefined)[];
  awaitsFirstUser: () => Promise<boolean>;
}): Promise<string | undefined> {
  const api = config.routes.api.replace(/\/+$/, '');
  const admin = config.routes.admin.replace(/\/+$/, '');
  const [login, createFirstUser] = [
    config.admin.routes.login,
    config.admin.routes.createFirstUser,
  ].map((path) => formatAdminURL({ adminRoute: config.routes.admin, path }));

  for (const candidate of candidates) {
    if (candidate === undefined) continue;
    let url: URL;
    try {
      url = new URL(safeReturnTo(candidate, origin), origin);
    } catch {
      continue;
    }

    const path = url.pathname.replace(/(.)\/+$/, '$1');
    let { pathname } = url;

    if (path === login || path === createFirstUser) {
      const fresh = await awaitsFirstUser();
      if (path === createFirstUser && !fresh) continue;
      if (fresh) pathname = createFirstUser;
    } else if ((api && inside(path, api)) || inside(path, admin)) {
      continue;
    }

    const query = url.search
      .slice(1)
      .split('&')
      .filter((pair) => pair && !new URLSearchParams(pair).has('error'));

    query.push(`error=${reason}`);

    return `${pathname}?${query.join('&')}${url.hash}`;
  }

  return undefined;
}

function firstUserCheck(
  req: FrogBotRequest,
  config: Pick<SanitizedConfig, 'admin' | 'collections'>,
): () => Promise<boolean> {
  let answer: Promise<boolean> | undefined;

  return () => {
    answer ??= (async () => {
      const collection = config.collections.find(({ slug }) => slug === config.admin.user);
      if (!collection?.auth || collection.auth.disableLocalStrategy) return false;

      try {
        return !(await req.frogbot.db.findOne({ collection: collection.slug }));
      } catch (err) {
        req.frogbot.logger.error(
          { err },
          '[frogbot] sign-in failure could not look up a first user',
        );

        return false;
      }
    })();

    return answer;
  };
}

/**
 * A sign-in endpoint's answer to a failure. The detail is logged with the request id first. An API
 * caller gets the Problem. A browser goes to the sign-in's `errorTo`, else the collection's
 * `errorURL`, with a fixed `?error=` code; when neither is usable, the admin collection returns to
 * the admin login page (create-first-user while it has no user, as Payload's admin does) and any
 * other collection gets a page with that code's message.
 */
export async function signInFailureResponse({
  req,
  error,
  headers,
  collectionSlug,
  denied,
  errorTo,
  errorURL,
}: {
  req: FrogBotRequest;
  error: unknown;
  headers: Headers;
  collectionSlug: string;
  denied?: boolean;
  /** The sign-in's own error destination, as the start endpoint received it. */
  errorTo?: string;
  /** The collection's `signInErrorURL`. */
  errorURL?: string;
}): Promise<Response> {
  const problem = problemResponse(error, { req, logger: req.frogbot.logger });

  if (!isNavigation(req.headers)) {
    problem.headers.forEach((value, key) => headers.set(key, value));

    return new Response(problem.body, { status: problem.status, headers });
  }

  const requestId = problem.headers.get('x-request-id');
  if (requestId) headers.set('x-request-id', requestId);

  const reason = signInFailure(error, denied);
  const config = await req.frogbot.config._internal.payloadConfig;
  const location = await errorDestination({
    config,
    origin: config.serverURL || new URL(req.url!).origin,
    reason,
    candidates: [
      errorTo,
      errorURL,
      collectionSlug === config.admin.user
        ? formatAdminURL({ adminRoute: config.routes.admin, path: config.admin.routes.login })
        : undefined,
    ],
    awaitsFirstUser: firstUserCheck(req, config),
  });

  if (location) {
    headers.set('location', location);

    return new Response(null, { status: 302, headers });
  }

  return failurePage({
    message: req.t(SIGN_IN_FAILURES[reason] as Parameters<FrogBotRequest['t']>[0]),
    back: req.t('frogbot:back' as Parameters<FrogBotRequest['t']>[0]),
    lang: req.i18n.language,
    status: problem.status,
    headers,
  });
}

import { formatAdminURL } from 'payload/shared';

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
};

/** Whether a request is a browser navigation, which renders the answer as a page. */
export const isNavigation = (headers: Headers) =>
  headers.get('sec-fetch-mode') === 'navigate' ||
  /(^|[\s,])text\/html([\s;,]|$)/i.test(headers.get('accept') ?? '');

/** The reason a browser is shown for `error`; `denied` is the provider's `error=access_denied`. */
export const signInFailure = (error: unknown, denied = false): SignInFailure =>
  denied ? 'access_denied' : (failureForCode[toFrogBotError(error).code] ?? 'failed');

/**
 * A sign-in endpoint's answer to a failure. The detail is logged with the request id first. An API
 * caller gets the Problem; a browser goes back to the admin login page with a fixed `?error=` code,
 * or, for a collection with no login page, gets a page with that code's message.
 */
export async function signInFailureResponse({
  req,
  error,
  headers,
  collectionSlug,
  denied,
}: {
  req: FrogBotRequest;
  error: unknown;
  headers: Headers;
  collectionSlug: string;
  denied?: boolean;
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

  if (collectionSlug === config.admin.user) {
    const login = formatAdminURL({
      adminRoute: config.routes.admin,
      path: config.admin.routes.login,
    });

    headers.set('location', `${login}?error=${reason}`);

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

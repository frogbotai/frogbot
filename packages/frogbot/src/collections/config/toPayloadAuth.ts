import type { CollectionConfig as PayloadCollectionConfig } from 'payload';

import { validateMaxSessionAge } from '../../auth/sessionAge.js';
import { buildSignInStrategy } from '../../auth/signIn/strategy.js';
import type { AuthConfig } from '../../auth/types.js';
import {
  type AttachFrogBot,
  type ResolveFrogBot,
  wrapAuthEmail,
  wrapAuthStrategies,
} from '../../config/wrapRequest.js';

const SAME_SITE = { lax: 'Lax', none: 'None', strict: 'Strict' } as const;

type PayloadAuth = Exclude<NonNullable<PayloadCollectionConfig['auth']>, boolean>;

type PayloadCookies = PayloadAuth['cookies'];

function toPayloadCookies({
  sameSite,
  ...cookies
}: NonNullable<AuthConfig['cookies']>): PayloadCookies {
  return { ...cookies, ...(sameSite ? { sameSite: SAME_SITE[sameSite] } : {}) };
}

function toPayloadLoginWithUsername(
  loginWithUsername: NonNullable<AuthConfig['loginWithUsername']>,
): PayloadAuth['loginWithUsername'] {
  if (typeof loginWithUsername === 'boolean') return loginWithUsername;

  const { allowEmailLogin, ...rest } = loginWithUsername;

  return allowEmailLogin === false
    ? { ...rest, allowEmailLogin, requireUsername: true }
    : { ...rest, ...(allowEmailLogin ? { allowEmailLogin } : {}) };
}

/** A collection's `auth` as Payload's, with FrogBot's sign-in strategy when it takes sign-in. */
export function toPayloadAuth({
  slug,
  auth,
  takesSignIn,
  attachFrogBot,
  resolveFrogBot,
}: {
  slug: string;
  auth: AuthConfig;
  takesSignIn: boolean;
  attachFrogBot: AttachFrogBot;
  resolveFrogBot: ResolveFrogBot;
}): PayloadAuth {
  if (Object.hasOwn(auth, 'useAPIKey')) {
    throw new Error(
      `[frogbot] Collection '${slug}' auth has no built-in API keys. Remove useAPIKey and see https://docs.frogbot.ai/authentication/api-keys.`,
    );
  }

  validateMaxSessionAge({ slug, auth });

  const {
    maxSessionAge: _maxSessionAge,
    signIn: _signIn,
    signInErrorURL: _signInErrorURL,
    strategies,
    cookies,
    forgotPassword,
    loginWithUsername,
    verify,
    ...collectionAuth
  } = auth;

  const sessionStrategy =
    takesSignIn && auth.disableLocalStrategy ? [buildSignInStrategy(slug)] : [];

  return {
    ...collectionAuth,
    ...(loginWithUsername !== undefined
      ? { loginWithUsername: toPayloadLoginWithUsername(loginWithUsername) }
      : {}),
    ...(cookies ? { cookies: toPayloadCookies(cookies) } : {}),
    ...(verify !== undefined
      ? { verify: typeof verify === 'object' ? wrapAuthEmail(verify, attachFrogBot) : verify }
      : {}),
    ...(forgotPassword ? { forgotPassword: wrapAuthEmail(forgotPassword, attachFrogBot) } : {}),
    ...(strategies || sessionStrategy.length
      ? {
          strategies: [
            ...wrapAuthStrategies({
              collection: slug,
              strategies: strategies ?? [],
              resolveFrogBot,
            }),
            ...sessionStrategy,
          ],
        }
      : {}),
  };
}

import type { SanitizedCollectionConfig } from 'payload';

import type { CollectionConfig } from '../../collections/config/types.js';
import { safeReturnTo } from '../../connections/oauth/state.js';
import { isPieceInstance, pieceInstanceDefinition } from '../../pieces/definePiece.js';
import type { SignInMethod } from '../../pieces/types.js';

const isSitePath = (value: string) => {
  try {
    safeReturnTo(value, 'https://site.invalid');

    return value.startsWith('/');
  } catch {
    return false;
  }
};

export function assertSignInCollection(collection: CollectionConfig): void {
  const auth = collection.auth;
  const fail = (message: string): never => {
    throw new Error(`[frogbot] Collection '${collection.slug}' signIn ${message}`);
  };

  if (!auth) fail('requires an auth collection.');
  if (
    typeof auth === 'object' &&
    auth.disableLocalStrategy &&
    (typeof auth.disableLocalStrategy !== 'object' || !auth.disableLocalStrategy.enableFields)
  ) {
    fail('requires disableLocalStrategy.enableFields to retain identity and session fields.');
  }

  if (
    typeof auth === 'object' &&
    typeof auth.loginWithUsername === 'object' &&
    auth.loginWithUsername.allowEmailLogin === false
  ) {
    fail('requires unique email identity; allowEmailLogin cannot be false.');
  }

  const email = collection.fields.find((field) => 'name' in field && field.name === 'email');
  if (
    email &&
    (email.type !== 'email' || email.unique === false || email.localized || email.virtual)
  ) {
    fail('requires a unique, stored, non-localized email field.');
  }
}

function frogbotCustom(collection: CollectionConfig): Record<string, unknown> {
  const frogbot: unknown = collection.custom?.frogbot;

  return frogbot && typeof frogbot === 'object' ? (frogbot as Record<string, unknown>) : {};
}

/** Whether a plugin marked the collection with `enableSignIn`. */
export const enablesSignIn = (collection: CollectionConfig): boolean =>
  frogbotCustom(collection).signInCollection === true;

/**
 * Marks an auth collection as taking sign-in from a plugin's own method, such as SAML, which then
 * ends with `completeSignIn`. Core treats it as it treats a collection with `auth.signIn`: sessions
 * are coordinated, SQLite runs in transactions, and with `disableLocalStrategy` the sign-in session
 * strategy is added. Throws what `auth.signIn` would on a collection that can't hold a sign-in
 * identity.
 */
export function enableSignIn<T extends CollectionConfig>(collection: T): T {
  assertSignInCollection(collection);

  return {
    ...collection,
    custom: {
      ...collection.custom,
      frogbot: { ...frogbotCustom(collection), signInCollection: true },
    },
  };
}

export function validateSignIn(collection: CollectionConfig): SignInMethod[] {
  const auth = collection.auth;
  if (!auth || typeof auth !== 'object' || auth.signIn === undefined) return [];
  const fail = (message: string): never => {
    throw new Error(`[frogbot] Collection '${collection.slug}' signIn ${message}`);
  };

  if (!Array.isArray(auth.signIn)) fail('must be an array.');
  if (
    auth.signInErrorURL !== undefined &&
    (typeof auth.signInErrorURL !== 'string' || !isSitePath(auth.signInErrorURL))
  ) {
    throw new Error(
      `[frogbot] Collection '${collection.slug}' signInErrorURL must be a path on this site, such as '/sign-in-error'.`,
    );
  }

  if (!auth.signIn.length) return [];
  assertSignInCollection(collection);

  const slugs = new Set<string>();

  for (const method of auth.signIn) {
    if (!isPieceInstance(method)) fail('requires OAuth piece instances.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(method.slug)) fail('method slugs must be URL-safe.');
    if (slugs.has(method.slug)) fail(`has duplicate method slug '${method.slug}'.`);
    slugs.add(method.slug);
    const recipe = pieceInstanceDefinition(method).oauth;
    if (!recipe || typeof recipe.account !== 'function') {
      fail(
        `method '${method.slug}' requires an OAuth recipe with an account function returning email.`,
      );
    }

    if (
      typeof method.oauth?.clientId !== 'string' ||
      !method.oauth.clientId.trim() ||
      typeof method.oauth.clientSecret !== 'string' ||
      !method.oauth.clientSecret.trim()
    ) {
      fail(`method '${method.slug}' requires factory OAuth clientId and clientSecret.`);
    }
  }

  return auth.signIn;
}

export function validateSignInFields(collection: SanitizedCollectionConfig): void {
  const email = collection.flattenedFields.find((field) => field.name === 'email');
  const sessions = collection.flattenedFields.find((field) => field.name === 'sessions');
  if (
    !collection.auth ||
    email?.type !== 'email' ||
    !email.unique ||
    email.localized ||
    email.virtual ||
    (collection.auth.useSessions && sessions?.type !== 'array')
  ) {
    throw new Error(
      `[frogbot] Collection '${collection.slug}' signIn requires unique email identity and compatible session fields.`,
    );
  }
}

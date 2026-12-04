import { frogbotError } from '../errors/catalog.js';
import type { SignInClaims } from './types.js';

const MAX_GROUPS = 1000;
const MAX_GROUP_LENGTH = 256;

const refuse = (detail: string) =>
  frogbotError('oauth.account', { detail: `${detail}, so the sign-in was refused.` });

/**
 * Checks the claims a sign-in method passes on: a plain object whose `groups`, when sent, is a
 * list of at most 1,000 names of up to 256 characters. Returns a frozen copy, so one
 * `beforeSignIn` hook can't change what a later one sees. `undefined` becomes `{}`.
 */
export function parseSignInClaims(claims: unknown): SignInClaims {
  if (claims === undefined) return Object.freeze({});
  if (typeof claims !== 'object' || claims === null || Array.isArray(claims)) {
    throw refuse('The sign-in method passed claims that are not an object');
  }

  const record = claims as Record<string, unknown>;
  if (!Object.hasOwn(record, 'groups')) return Object.freeze({ ...record });

  const { groups } = record;
  if (!Array.isArray(groups) || !groups.every((group) => typeof group === 'string')) {
    throw refuse("The `groups` claim isn't a list of names");
  }

  if (groups.length > MAX_GROUPS) {
    throw refuse(`The \`groups\` claim lists more than ${MAX_GROUPS.toLocaleString('en')} groups`);
  }

  if (groups.some((group) => group.length > MAX_GROUP_LENGTH)) {
    throw refuse(`The \`groups\` claim has a name longer than ${MAX_GROUP_LENGTH} characters`);
  }

  return Object.freeze({ ...record, groups: Object.freeze([...groups]) });
}

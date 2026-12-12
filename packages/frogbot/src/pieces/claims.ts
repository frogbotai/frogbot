import { requestIdFor } from '../errors/afterError.js';
import { frogbotError } from '../errors/catalog.js';
import type { FrogBotRequest } from '../types/request.js';
import type { SignInClaims } from './types.js';

const MAX_GROUPS = 1000;
const MAX_GROUP_LENGTH = 256;

/** Who passed the claims, for the refusal's detail and the operator's warning. */
export type SignInClaimsContext = { method: string; req: FrogBotRequest };

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) deepFreeze(inner);

    Object.freeze(value);
  }

  return value;
}

/**
 * Checks the claims a sign-in method passes on: a plain object whose `groups`, when sent, is a
 * list of at most 1,000 names of up to 256 characters. Returns a deeply frozen copy, so one
 * `beforeSignIn` hook can't change what a later one sees. `undefined` becomes `{}`. With
 * `context`, a refusal names the method and logs the fix as a warning with the request id.
 */
export function parseSignInClaims(claims: unknown, context?: SignInClaimsContext): SignInClaims {
  const who = context ? `\`${context.method}\`` : 'The sign-in method';
  const refuse = (detail: string, fix: string, claim?: string) => {
    context?.req.frogbot?.logger.warn(
      { requestId: requestIdFor(context.req), method: context.method, ...(claim && { claim }) },
      `[frogbot] ${who} sign-in refused: ${detail}. ${fix}`,
    );

    return frogbotError('oauth.claims', { detail: `${detail}, so the sign-in was refused.` });
  };

  if (claims === undefined) return Object.freeze({});
  if (typeof claims !== 'object' || claims === null || Array.isArray(claims)) {
    throw refuse(
      `${who} passed claims that are not an object`,
      'Fix the sign-in method to pass an object.',
    );
  }

  let record: Record<string, unknown>;
  try {
    record = structuredClone(claims) as Record<string, unknown>;
  } catch {
    throw refuse(
      `${who} passed claims that aren't plain data`,
      'Fix the sign-in method to pass JSON values only.',
    );
  }

  if (!Object.hasOwn(record, 'groups')) return deepFreeze(record);

  const { groups } = record;
  if (!Array.isArray(groups) || !groups.every((group) => typeof group === 'string')) {
    throw refuse(
      `${who} sent a \`groups\` claim that isn't a list of names`,
      'Make the provider send `groups` as a list of group names.',
      'groups',
    );
  }

  const narrow =
    "Narrow the provider's groups filter, or send only the groups assigned to this app.";

  if (groups.length > MAX_GROUPS) {
    throw refuse(
      `${who} sent a \`groups\` claim with more than ${MAX_GROUPS.toLocaleString('en')} groups`,
      narrow,
      'groups',
    );
  }

  if (groups.some((group) => group.length > MAX_GROUP_LENGTH)) {
    throw refuse(
      `${who} sent a \`groups\` claim with a name longer than ${MAX_GROUP_LENGTH} characters`,
      narrow,
      'groups',
    );
  }

  return deepFreeze(record);
}

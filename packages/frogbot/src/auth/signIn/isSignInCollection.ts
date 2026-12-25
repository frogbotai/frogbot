import type { CollectionConfig } from 'payload';

/** Whether an auth collection takes sign-in, from `auth.signIn` or a plugin's `enableSignIn`. */
export function isSignInCollection(
  collection: Pick<CollectionConfig, 'custom'> | undefined,
): boolean {
  return collection?.custom?.frogbot?.signInCollection === true;
}

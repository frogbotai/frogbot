type MarkedCollection = { custom?: { frogbot?: { signInCollection?: boolean } } };

/** Whether an auth collection takes sign-in, from `auth.signIn` or a plugin's `enableSignIn`. */
export function isSignInCollection(collection: MarkedCollection | undefined): boolean {
  return collection?.custom?.frogbot?.signInCollection === true;
}

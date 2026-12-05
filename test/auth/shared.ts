export const usersSlug = 'users';
export const cappedSlug = 'capped';
export const coordinatedSlug = 'coordinated';
export const shortSlug = 'short';
export const hookedSlug = 'hooked';
export const strippingSlug = 'stripping';
export const minterSlug = 'minter';
export const signInOnlySlug = 'sign-in-only';

export const testUserEmail = 'admin@frogbot.local';
export const testUserPassword = 'frogbot-auth-password';

/** Tokens that the `hooked` collection's own refresh hooks saw. */
export const seenByHooks: {
  hook: 'afterOperation' | 'afterRefresh';
  exp: number;
  token: string;
}[] = [];

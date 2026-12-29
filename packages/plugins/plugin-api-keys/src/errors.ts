import { defineErrors, frogbotError } from 'frogbot';

/** The API key plugin's error codes. */
export const apiKeyError = defineErrors({
  'api-keys.refused': {
    status: 401,
    title: 'This API key was revoked or has expired.',
    hint: 'Mint a new key, or sign in.',
    exit: 3,
    docs: '/plugins/api-keys#revoked-and-expired-keys',
    causes: ['The key was revoked.', 'The key passed its `expiresAt`.'],
    fix: ['Mint a new key, or sign in.', "Replace the old key wherever it's stored."],
  },
  'api-keys.session-required': {
    status: 403,
    title: "This API key can't mint or rotate API keys.",
    hint: 'Sign in, or use a key that can mint keys.',
    exit: 3,
    docs: '/plugins/api-keys#keys-that-mint-keys',
  },
  'api-keys.not-found': {
    status: 404,
    title: 'API key not found.',
    hint: 'List your keys to find its id.',
    docs: '/plugins/api-keys#role-aware-access',
  },
  'api-keys.field-locked': {
    status: 403,
    title: "An API key can't change this field on a key.",
    hint: 'Sign in to change it.',
    exit: 3,
    docs: '/plugins/api-keys#fields-from-other-plugins',
  },
  'api-keys.expired': {
    status: 400,
    title: 'This key has expired.',
    hint: 'Mint a new key instead.',
    docs: '/plugins/api-keys#expiring-keys',
  },
});

/** The 400 for one field of a request, with the same words in `detail` and on the field. */
export function invalidField(path: string, message: string) {
  return frogbotError('request.invalid', { detail: message, fields: [{ path, message }] });
}

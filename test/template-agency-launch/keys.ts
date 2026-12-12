import type { LaunchKeys } from '../../templates/agency/src/launch/index.js';

/** Made-up keys: every call to Google, Resend and Stripe is answered by the test's fake `fetch`. */
export const launchTestKeys = {
  google: { clientId: 'google-client-id', clientSecret: 'google-client-secret' },
  email: {
    apiKey: 're_test_key',
    from: { address: 'studio@example.com', name: 'Pondside Studio' },
  },
  stripe: { secretKey: 'sk_test_key', webhookSecret: 'whsec_test_secret' },
} satisfies LaunchKeys;

/** The app's public address in tests: email links use it, never the address a request came through. */
export const launchTestServerURL = 'https://studio.example';

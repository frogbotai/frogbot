/** The keys that turn on the launch kit. Each piece stays off while its key is missing. */
export type LaunchKeys = {
  /** Google sign-in: an OAuth client from Google Cloud. */
  google?: { clientId: string; clientSecret: string };
  /** Email through Resend: the API key and the sender. */
  email?: { apiKey: string; from: { address: string; name: string } };
  /** Stripe pay links on sent invoices, and the webhook that marks them paid. */
  stripe?: { secretKey: string; webhookSecret?: string };
};

const set = (value: string | undefined) =>
  value?.trim() ? value.trim() : undefined;

/**
 * Reads the launch kit's keys from the environment:
 *
 * - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` turn on Google sign-in.
 * - `RESEND_API_KEY` turns on email, sent from `EMAIL_FROM` as `EMAIL_FROM_NAME`.
 * - `STRIPE_SECRET_KEY` turns on pay links; `STRIPE_WEBHOOK_SECRET` lets Stripe mark invoices paid.
 */
export function launchKeys(
  env: Record<string, string | undefined> = process.env,
): LaunchKeys {
  const clientId = set(env.GOOGLE_CLIENT_ID);
  const clientSecret = set(env.GOOGLE_CLIENT_SECRET);
  const resendKey = set(env.RESEND_API_KEY);
  const stripeKey = set(env.STRIPE_SECRET_KEY);

  return {
    google: clientId && clientSecret ? { clientId, clientSecret } : undefined,
    email: resendKey
      ? {
          apiKey: resendKey,
          from: {
            address: set(env.EMAIL_FROM) ?? 'onboarding@resend.dev',
            name: set(env.EMAIL_FROM_NAME) ?? 'Pondside Studio',
          },
        }
      : undefined,
    stripe: stripeKey
      ? { secretKey: stripeKey, webhookSecret: set(env.STRIPE_WEBHOOK_SECRET) }
      : undefined,
  };
}

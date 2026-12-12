import { createGoogle } from '@frogbotai/piece-google';
import { createResend } from '@frogbotai/piece-resend';
import { stripePlugin } from '@frogbotai/plugin-stripe';
import type { CollectionConfig, Plugin } from 'frogbot';
import { definePlugin } from 'frogbot';

import { emailNotification, emailSentInvoice, sendEmailTask } from './email';
import type { LaunchKeys } from './keys';
import { dropPayLink, payLink, stripeCheckoutHandler } from './stripe';

type Hooks = NonNullable<CollectionConfig['hooks']>;

const withAfterChange = (
  collection: CollectionConfig,
  hooks: NonNullable<Hooks['afterChange']>,
): CollectionConfig => ({
  ...collection,
  hooks: {
    ...collection.hooks,
    afterChange: [...(collection.hooks?.afterChange ?? []), ...hooks],
  },
});

/**
 * Wires the keys that are set into the app: Google on the users' sign-in page, Resend as the
 * app's email, and Stripe pay links on invoices. Email links into the app use `serverURL`. It runs after the other plugins, so it reaches
 * the notifications collection.
 */
const launchKitPlugin = definePlugin<LaunchKeys>({
  slug: 'agency-launch-kit',
  order: 100,
  plugin: ({ config, options: { email, google, stripe } }) => {
    const users = config.admin?.user ?? 'users';
    const sender = email?.from.name ?? 'Pondside Studio';

    const collections = config.collections?.map((collection) => {
      if (collection.slug === users && google) {
        const auth = typeof collection.auth === 'object' ? collection.auth : {};

        return {
          ...collection,
          auth: {
            ...auth,
            signIn: [...(auth.signIn ?? []), createGoogle({ oauth: google })],
          },
        };
      }

      if (collection.slug === 'invoices') {
        const invoices = withAfterChange(collection, [
          ...(stripe ? [payLink(stripe)] : []),
          ...(email ? [emailSentInvoice({ sender })] : []),
        ]);

        return stripe
          ? {
              ...invoices,
              hooks: {
                ...invoices.hooks,
                afterDelete: [
                  ...(invoices.hooks?.afterDelete ?? []),
                  dropPayLink(stripe),
                ],
              },
            }
          : invoices;
      }

      if (collection.slug === 'notifications' && email) {
        return withAfterChange(collection, [
          emailNotification({ serverURL: config.serverURL }),
        ]);
      }

      return collection;
    });

    return {
      ...config,
      collections,
      jobs: {
        ...config.jobs,
        tasks: [...(config.jobs?.tasks ?? []), sendEmailTask],
      },
      ...(email
        ? {
            email: createResend({
              auth: { apiKey: email.apiKey },
              from: email.from,
            }),
          }
        : {}),
    };
  },
});

/**
 * The launch kit: Google sign-in, email and Stripe pay links, each on only when its key is set.
 * With no keys it adds only the email task, which nothing queues, and the app runs as it is.
 */
export function launchKit(keys: LaunchKeys): Plugin[] {
  return [
    launchKitPlugin(keys),
    ...(keys.stripe
      ? [
          stripePlugin({
            stripeSecretKey: keys.stripe.secretKey,
            stripeWebhooksEndpointSecret: keys.stripe.webhookSecret,
            isTestKey: keys.stripe.secretKey.startsWith('sk_test_'),
            webhooks: {
              'checkout.session.completed': stripeCheckoutHandler,
              'checkout.session.async_payment_succeeded': stripeCheckoutHandler,
            },
          }),
        ]
      : []),
  ];
}

export type { LaunchKeys } from './keys';
export { launchKeys } from './keys';

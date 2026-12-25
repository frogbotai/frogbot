import { times } from 'frogbot/pieces';
import { z } from 'zod';

import type { StripeResponse } from '../client.js';
import { defineAction } from '../define.js';
import { action, metadata, stripeObject } from '../factory.js';
import { customerOptions, subscriptionOptions } from '../options.js';

export const createSubscription = action({
  slug: 'createSubscription',
  label: { en: 'Create subscription' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'created a Stripe subscription'
      : `created ${calls.length} Stripe subscriptions`,
  description: 'Create a Stripe subscription.',
  input: z.object({
    customerId: z.string(),
    items: z
      .array(z.object({ priceId: z.string(), quantity: z.number().int().positive().optional() }))
      .min(1),
    collectionMethod: z.enum(['charge_automatically', 'send_invoice']).optional(),
    daysUntilDue: z.number().int().positive().optional(),
    trialPeriodDays: z.number().int().positive().optional(),
    defaultPaymentMethodId: z.string().optional(),
    metadata,
  }),
  path: 'subscriptions',
  map: ({
    customerId,
    items,
    collectionMethod,
    daysUntilDue,
    trialPeriodDays,
    defaultPaymentMethodId,
    metadata,
  }) => {
    if (daysUntilDue && collectionMethod !== 'send_invoice') {
      throw new Error('Days until due requires the send_invoice collection method.');
    }

    return {
      customer: customerId,
      items: items.map(({ priceId, quantity }) => ({ price: priceId, quantity })),
      collection_method: collectionMethod,
      days_until_due: daysUntilDue,
      trial_period_days: trialPeriodDays,
      default_payment_method: defaultPaymentMethodId,
      metadata,
    };
  },
  options: { customerId: customerOptions },
});

export const cancelSubscription = action({
  slug: 'cancelSubscription',
  label: { en: 'Cancel subscription' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'canceled a Stripe subscription'
      : `canceled ${calls.length} Stripe subscriptions`,
  description: 'Cancel a Stripe subscription now or at period end.',
  input: z.object({ subscriptionId: z.string(), cancelAtPeriodEnd: z.boolean().default(false) }),
  path: ({ subscriptionId }) => `subscriptions/${encodeURIComponent(subscriptionId)}`,
  method: ({ cancelAtPeriodEnd }) => (cancelAtPeriodEnd ? 'POST' : 'DELETE'),
  map: ({ cancelAtPeriodEnd }) => ({ cancel_at_period_end: cancelAtPeriodEnd }),
  options: { subscriptionId: subscriptionOptions },
});

function unixSeconds(date?: string) {
  return date === undefined ? undefined : Math.floor(Date.parse(date) / 1000);
}

function hasPrice(subscription: StripeResponse, priceIds?: string[]) {
  if (!priceIds?.length) return true;

  const items = subscription.items as { data?: Array<{ price?: { id?: unknown } }> } | undefined;

  return (
    items?.data?.some(
      ({ price }) => typeof price?.id === 'string' && priceIds.includes(price.id),
    ) ?? false
  );
}

export const searchSubscriptions = defineAction({
  slug: 'searchSubscriptions',
  label: { en: 'Search subscriptions' },
  summary: times('searched Stripe subscriptions'),
  description: 'List and filter Stripe subscriptions.',
  input: z.object({
    priceIds: z.array(z.string()).optional(),
    status: z
      .enum([
        'active',
        'past_due',
        'unpaid',
        'canceled',
        'incomplete',
        'incomplete_expired',
        'trialing',
        'paused',
      ])
      .optional(),
    customerId: z.string().optional(),
    createdAfter: z.string().datetime().optional(),
    createdBefore: z.string().datetime().optional(),
    limit: z.number().int().min(0).default(100),
    includeCustomerDetails: z.boolean().default(false),
  }),
  output: stripeObject,
  idempotent: true,
  async run({ client, input }) {
    const matches: StripeResponse[] = [];
    let startingAfter: string | undefined;

    do {
      const page = await client.request('subscriptions', 'GET', {
        status: input.status,
        customer: input.customerId,
        'created[gte]': unixSeconds(input.createdAfter),
        'created[lte]': unixSeconds(input.createdBefore),
        limit: 100,
        starting_after: startingAfter,
        expand: input.includeCustomerDetails ? ['data.customer'] : undefined,
      });

      const subscriptions = Array.isArray(page.data) ? (page.data as StripeResponse[]) : [];
      const lastId = subscriptions.at(-1)?.id;

      matches.push(...subscriptions.filter((entry) => hasPrice(entry, input.priceIds)));
      startingAfter = page.has_more === true && typeof lastId === 'string' ? lastId : undefined;
    } while (startingAfter && (input.limit === 0 || matches.length < input.limit));

    const data = input.limit === 0 ? matches : matches.slice(0, input.limit);

    return { data, has_more: startingAfter !== undefined || data.length < matches.length };
  },
});

import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import type { StripeResponse } from './client.js';
import {
  action,
  customerOptions,
  invoiceOptions,
  metadata,
  optionalAddress,
  subscriptionOptions,
} from './factory.js';

export const createCustomer = action({
  slug: 'createCustomer',
  label: { en: 'Create customer' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Stripe customer ${name}`,
          'created a Stripe customer',
        )
      : `created ${calls.length} Stripe customers`,
  description: 'Create a Stripe customer.',
  input: z.object({
    email: z.string().email(),
    name: z.string(),
    description: z.string().optional(),
    phone: z.string().optional(),
    ...optionalAddress,
  }),
  path: 'customers',
  map: ({ line1, postalCode, city, state, country, ...customer }) => ({
    ...customer,
    address: { line1, postal_code: postalCode, city, state, country },
  }),
});

export const createInvoice = action({
  slug: 'createInvoice',
  label: { en: 'Create invoice' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'created a Stripe invoice' : `created ${calls.length} Stripe invoices`,
  description: 'Create a Stripe invoice for a customer.',
  input: z.object({
    customerId: z.string(),
    description: z.string().optional(),
    daysUntilDue: z.number().int().positive().optional(),
  }),
  path: 'invoices',
  map: ({ customerId, description, daysUntilDue }) => ({
    customer: customerId,
    description,
    collection_method: daysUntilDue ? 'send_invoice' : undefined,
    days_until_due: daysUntilDue,
  }),
  options: { customerId: customerOptions },
});

export const searchCustomers = action({
  slug: 'searchCustomers',
  label: { en: 'Search customers' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.email,
          (email) => `searched Stripe customers for ${email}`,
          'searched Stripe customers',
        )
      : `searched Stripe customers ${calls.length} times`,
  description: 'Search Stripe customers by email.',
  input: z.object({ email: z.string().email() }),
  path: 'customers/search',
  method: 'GET',
  idempotent: true,
  map: ({ email }) => ({ query: `email:'${email.replaceAll("'", "\\'")}'` }),
});

export const searchSubscriptions = action({
  slug: 'searchSubscriptions',
  label: { en: 'Search subscriptions' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'searched Stripe subscriptions'
      : `searched Stripe subscriptions ${calls.length} times`,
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
  path: 'subscriptions',
  method: 'GET',
  idempotent: true,
  map: ({
    priceIds,
    status,
    customerId,
    createdAfter,
    createdBefore,
    limit,
    includeCustomerDetails,
  }) => ({
    price: priceIds?.[0],
    status,
    customer: customerId,
    'created[gte]': createdAfter ? Math.floor(Date.parse(createdAfter) / 1000) : undefined,
    'created[lte]': createdBefore ? Math.floor(Date.parse(createdBefore) / 1000) : undefined,
    limit: limit === 0 ? 100 : limit,
    expand: includeCustomerDetails ? ['data.customer'] : undefined,
  }),
});

searchSubscriptions.run = async ({ client, input }) => {
  const subscriptions: StripeResponse[] = [];
  let startingAfter: string | undefined;

  do {
    const page = await client.request('subscriptions', 'GET', {
      status: input.status,
      customer: input.customerId,
      'created[gte]': input.createdAfter
        ? Math.floor(Date.parse(input.createdAfter) / 1000)
        : undefined,
      'created[lte]': input.createdBefore
        ? Math.floor(Date.parse(input.createdBefore) / 1000)
        : undefined,
      limit: 100,
      starting_after: startingAfter,
      expand: input.includeCustomerDetails ? ['data.customer'] : undefined,
    });

    const pageItems = Array.isArray(page.data) ? (page.data as StripeResponse[]) : [];

    subscriptions.push(...pageItems);

    startingAfter =
      page.has_more === true && typeof pageItems.at(-1)?.id === 'string'
        ? (pageItems.at(-1)?.id as string)
        : undefined;
  } while (startingAfter && (input.limit === 0 || subscriptions.length < input.limit));

  const filtered = input.priceIds?.length
    ? subscriptions.filter((subscription) => {
        const items = subscription.items as
          { data?: Array<{ price?: { id?: unknown } }> } | undefined;

        return (
          items?.data?.some(
            ({ price }) => typeof price?.id === 'string' && input.priceIds?.includes(price.id),
          ) ?? false
        );
      })
    : subscriptions;

  const data = input.limit === 0 ? filtered : filtered.slice(0, input.limit);

  return { data, has_more: startingAfter !== undefined };
};

export const getCustomer = action({
  slug: 'getCustomer',
  label: { en: 'Get customer' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Stripe customer' : `got ${calls.length} Stripe customers`,
  description: 'Get a Stripe customer by ID.',
  input: z.object({ customerId: z.string() }),
  path: ({ customerId }) => `customers/${encodeURIComponent(customerId)}`,
  method: 'GET',
  idempotent: true,
  options: { customerId: customerOptions },
});

export const updateCustomer = action({
  slug: 'updateCustomer',
  label: { en: 'Update customer' },
  summary: ({ calls }) =>
    calls.length === 1
      ? calls[0].input.name
        ? quoted(
            calls[0].input.name,
            (name) => `updated Stripe customer ${name}`,
            'updated a Stripe customer',
          )
        : 'updated a Stripe customer'
      : `updated ${calls.length} Stripe customers`,
  description: 'Update a Stripe customer.',
  input: z.object({
    customerId: z.string(),
    email: z.string().email().optional(),
    name: z.string().optional(),
    description: z.string().optional(),
    phone: z.string().optional(),
    ...optionalAddress,
  }),
  path: ({ customerId }) => `customers/${encodeURIComponent(customerId)}`,
  map: ({ customerId: _customerId, line1, postalCode, city, state, country, ...customer }) => ({
    ...customer,
    address: { line1, postal_code: postalCode, city, state, country },
  }),
  options: { customerId: customerOptions },
});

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

const getInvoiceInput = z.object({ invoiceId: z.string() });

export const getInvoice = action({
  slug: 'getInvoice',
  label: { en: 'Get invoice' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Stripe invoice' : `got ${calls.length} Stripe invoices`,
  description: 'Get a Stripe invoice selected from available invoices.',
  input: getInvoiceInput,
  path: ({ invoiceId }) => `invoices/${encodeURIComponent(invoiceId)}`,
  method: 'GET',
  idempotent: true,
  options: { invoiceId: invoiceOptions },
});

export const findInvoice = action({
  slug: 'findInvoice',
  label: { en: 'Find invoice' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'found a Stripe invoice' : `found ${calls.length} Stripe invoices`,
  description: 'Find a Stripe invoice from an explicitly supplied ID.',
  input: getInvoiceInput,
  path: ({ invoiceId }) => `invoices/${encodeURIComponent(invoiceId)}`,
  method: 'GET',
  idempotent: true,
});

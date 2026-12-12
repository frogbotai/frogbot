import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import type { StripeResponse } from './client.js';
import {
  cancelSubscription,
  createCustomer,
  createInvoice,
  createSubscription,
  findInvoice,
  getCustomer,
  getInvoice,
  searchCustomers,
  searchSubscriptions,
  updateCustomer,
} from './customers.js';
import { defineCustomApiCall } from './define.js';
import {
  action,
  customerOptions,
  metadata,
  paymentIntentOptions,
  paymentLinkOptions,
  payoutOptions,
  productOptions,
} from './factory.js';

function amountText(amount: number, currency: string) {
  const code = currency.trim().toUpperCase();

  return code ? `${amount} ${code}` : `${amount}`;
}

export const createPaymentIntent = action({
  slug: 'createPaymentIntent',
  label: { en: 'Create payment intent' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `created a Stripe payment intent for ${amountText(calls[0].input.amount, calls[0].input.currency)}`
      : `created ${calls.length} Stripe payment intents`,
  description: 'Create a Stripe payment intent.',
  input: z.object({
    amount: z.number().positive(),
    currency: z.string().length(3),
    customerId: z.string().optional(),
    paymentMethodId: z.string().optional(),
    confirm: z.boolean().default(false),
    returnUrl: z.string().url().optional(),
    description: z.string().optional(),
    receiptEmail: z.string().email().optional(),
  }),
  path: 'payment_intents',
  map: ({
    amount,
    currency,
    customerId,
    paymentMethodId,
    confirm,
    returnUrl,
    description,
    receiptEmail,
  }) => {
    if (confirm && !paymentMethodId) {
      throw new Error('Payment Method ID is required when confirming a payment.');
    }

    return {
      amount: Math.round(amount * 100),
      currency,
      customer: customerId,
      payment_method: paymentMethodId,
      confirm,
      return_url: returnUrl,
      description,
      receipt_email: receiptEmail,
    };
  },
  options: { customerId: customerOptions },
});

export const createProduct = action({
  slug: 'createProduct',
  label: { en: 'Create product' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Stripe product ${name}`,
          'created a Stripe product',
        )
      : `created ${calls.length} Stripe products`,
  description: 'Create a Stripe product.',
  input: z.object({
    name: z.string(),
    description: z.string().optional(),
    active: z.boolean().optional(),
    images: z.array(z.string().url()).max(8).optional(),
    url: z.string().url().optional(),
    metadata,
  }),
  path: 'products',
});

export const createPrice = action({
  slug: 'createPrice',
  label: { en: 'Create price' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `created a Stripe price of ${amountText(calls[0].input.unitAmount, calls[0].input.currency)}`
      : `created ${calls.length} Stripe prices`,
  description: 'Create a one-time or recurring Stripe price.',
  input: z.object({
    productId: z.string(),
    unitAmount: z.number().positive(),
    currency: z.string().length(3),
    recurringInterval: z.enum(['one_time', 'day', 'week', 'month', 'year']).default('one_time'),
    recurringIntervalCount: z.number().int().positive().optional(),
  }),
  path: 'prices',
  map: ({ productId, unitAmount, currency, recurringInterval, recurringIntervalCount }) => ({
    product: productId,
    unit_amount: Math.round(unitAmount * 100),
    currency,
    recurring:
      recurringInterval === 'one_time'
        ? undefined
        : { interval: recurringInterval, interval_count: recurringIntervalCount },
  }),
  options: { productId: productOptions },
});

export const getPayout = action({
  slug: 'getPayout',
  label: { en: 'Get payout' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Stripe payout' : `got ${calls.length} Stripe payouts`,
  description: 'Get a Stripe payout by ID.',
  input: z.object({ payoutId: z.string() }),
  path: ({ payoutId }) => `payouts/${encodeURIComponent(payoutId)}`,
  method: 'GET',
  idempotent: true,
  options: { payoutId: payoutOptions },
});

export const createRefund = action({
  slug: 'createRefund',
  label: { en: 'Create refund' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'created a Stripe refund' : `created ${calls.length} Stripe refunds`,
  description: 'Create a full or partial Stripe refund.',
  input: z.object({
    paymentIntentId: z.string(),
    amount: z.number().positive().optional(),
    reason: z.enum(['duplicate', 'fraudulent', 'requested_by_customer']).optional(),
    metadata,
  }),
  path: 'refunds',
  map: ({ paymentIntentId, amount, reason, metadata }) => ({
    payment_intent: paymentIntentId,
    amount: amount === undefined ? undefined : Math.round(amount * 100),
    reason,
    metadata,
  }),
  options: { paymentIntentId: paymentIntentOptions },
});

export const createPaymentLink = action({
  slug: 'createPaymentLink',
  label: { en: 'Create payment link' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'created a Stripe payment link'
      : `created ${calls.length} Stripe payment links`,
  description: 'Create a Stripe-hosted payment link.',
  input: z.object({
    lineItems: z
      .array(z.object({ priceId: z.string(), quantity: z.number().int().positive() }))
      .min(1),
    afterCompletion: z.enum(['hosted_confirmation', 'redirect']).optional(),
    redirectUrl: z.string().url().optional(),
    allowPromotionCodes: z.boolean().optional(),
    billingAddressCollection: z.enum(['auto', 'required']).optional(),
    metadata,
  }),
  path: 'payment_links',
  map: ({
    lineItems,
    afterCompletion,
    redirectUrl,
    allowPromotionCodes,
    billingAddressCollection,
    metadata,
  }) => {
    if (afterCompletion === 'redirect' && !redirectUrl) {
      throw new Error('Redirect URL is required for redirect completion.');
    }

    return {
      line_items: lineItems.map(({ priceId, quantity }) => ({ price: priceId, quantity })),
      after_completion: afterCompletion
        ? {
            type: afterCompletion,
            redirect: afterCompletion === 'redirect' ? { url: redirectUrl } : undefined,
          }
        : undefined,
      allow_promotion_codes: allowPromotionCodes,
      billing_address_collection: billingAddressCollection,
      metadata,
    };
  },
});

export const deactivatePaymentLink = action({
  slug: 'deactivatePaymentLink',
  label: { en: 'Deactivate payment link' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'deactivated a Stripe payment link'
      : `deactivated ${calls.length} Stripe payment links`,
  description: 'Deactivate a Stripe payment link.',
  input: z.object({ paymentLinkId: z.string() }),
  path: ({ paymentLinkId }) => `payment_links/${encodeURIComponent(paymentLinkId)}`,
  map: () => ({ active: false }),
  options: { paymentLinkId: paymentLinkOptions },
});

export const getPaymentIntent = action({
  slug: 'getPaymentIntent',
  label: { en: 'Get payment intent' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got a Stripe payment intent'
      : `got ${calls.length} Stripe payment intents`,
  description: 'Get a Stripe payment intent by ID.',
  input: z.object({ paymentIntentId: z.string() }),
  path: ({ paymentIntentId }) => `payment_intents/${encodeURIComponent(paymentIntentId)}`,
  method: 'GET',
  idempotent: true,
  options: { paymentIntentId: paymentIntentOptions },
});

export const customApiCall = defineCustomApiCall({
  name: 'Stripe',
  baseUrl: 'https://api.stripe.com',
  bodyEncoding: 'form',
  formArrays: 'index',
  authorize: ({ client, url, headers }) => client.authorize(url, headers),
});

export const stripeActionDefinitions = [
  createCustomer,
  createInvoice,
  searchCustomers,
  searchSubscriptions,
  getCustomer,
  updateCustomer,
  createPaymentIntent,
  createProduct,
  createPrice,
  createSubscription,
  cancelSubscription,
  getInvoice,
  getPayout,
  createRefund,
  createPaymentLink,
  deactivatePaymentLink,
  getPaymentIntent,
  findInvoice,
  customApiCall,
] as const;

export type { StripeResponse };

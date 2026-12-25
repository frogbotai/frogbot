import { z } from 'zod';

import { action, metadata } from '../factory.js';
import {
  customerOptions,
  paymentIntentOptions,
  paymentLinkOptions,
  payoutOptions,
} from '../options.js';

export function amountText(amount: number, currency: string) {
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

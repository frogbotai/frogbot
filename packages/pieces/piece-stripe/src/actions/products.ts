import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { action, metadata } from '../factory.js';
import { productOptions } from '../options.js';
import { amountText } from './payments.js';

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

import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { action } from '../factory.js';
import { customerOptions } from '../options.js';

const optionalAddress = {
  line1: z.string().optional(),
  postalCode: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  country: z.string().optional(),
};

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
      ? quoted(
          calls[0].input.name,
          (name) => `updated Stripe customer ${name}`,
          'updated a Stripe customer',
        )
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

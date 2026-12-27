import { z } from 'zod';

import { action } from '../factory.js';
import { customerOptions, invoiceOptions } from '../options.js';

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

export const getInvoice = action({
  slug: 'getInvoice',
  label: { en: 'Get invoice' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Stripe invoice' : `got ${calls.length} Stripe invoices`,
  description: 'Get a Stripe invoice selected from available invoices.',
  input: z.object({ invoiceId: z.string() }),
  path: ({ invoiceId }) => `invoices/${encodeURIComponent(invoiceId)}`,
  method: 'GET',
  idempotent: true,
  options: { invoiceId: invoiceOptions },
});

import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { accountingRequest } from '../client.js';
import { apiDefaults, defineAction } from '../define.js';
import { date, lineAmountType, lineItem, tenant } from '../schemas.js';

const createQuoteInput = z.object({
  ...tenant,
  contactId: z.string().min(1),
  date,
  expiryDate: date.optional(),
  lineItem,
  lineAmountTypes: lineAmountType.optional(),
  reference: z.string().optional(),
  quoteNumber: z.string().optional(),
  title: z.string().optional(),
  summary: z.string().optional(),
  terms: z.string().optional(),
  status: z.literal('DRAFT').default('DRAFT'),
});

export const createQuote = defineAction({
  ...apiDefaults,
  slug: 'createQuote',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.title,
          (title) => `created Xero quote ${title}`,
          'created a Xero quote',
        )
      : `created ${calls.length} Xero quotes`,
  label: 'Create quote',
  description: 'Create a draft quote.',
  input: createQuoteInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/Quotes',
      method: 'POST',
      body: {
        Quotes: [
          {
            Contact: { ContactID: input.contactId },
            Date: input.date,
            ExpiryDate: input.expiryDate,
            LineItems: [input.lineItem],
            LineAmountTypes: input.lineAmountTypes,
            Reference: input.reference,
            QuoteNumber: input.quoteNumber,
            Title: input.title,
            Summary: input.summary,
            Terms: input.terms,
            Status: input.status,
          },
        ],
      },
      signal,
    });
  },
});

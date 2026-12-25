import { z } from 'zod';

import { accountingRequest } from '../client.js';
import { apiDefaults, defineAction } from '../define.js';
import { date, lineAmountType, lineItem, tenant } from '../schemas.js';

const createCreditNoteInput = z.object({
  ...tenant,
  type: z.enum(['ACCRECCREDIT', 'ACCPAYCREDIT']).default('ACCRECCREDIT'),
  contactId: z.string().min(1),
  date: date.optional(),
  status: z.enum(['DRAFT', 'AUTHORISED']).default('DRAFT'),
  lineAmountTypes: lineAmountType.optional(),
  creditNoteNumber: z.string().optional(),
  reference: z.string().optional(),
  currencyCode: z.string().optional(),
  brandingThemeId: z.string().optional(),
  lineItems: z.array(lineItem).optional(),
});

export const createCreditNote = defineAction({
  ...apiDefaults,
  slug: 'createCreditNote',
  summary: ({ calls }) =>
    calls.length === 1 ? 'created a Xero credit note' : `created ${calls.length} Xero credit notes`,
  label: 'Create credit note',
  description: 'Create a credit note.',
  input: createCreditNoteInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/CreditNotes',
      method: 'POST',
      body: {
        CreditNotes: [
          {
            Type: input.type,
            Contact: { ContactID: input.contactId },
            Date: input.date,
            Status: input.status,
            LineAmountTypes: input.lineAmountTypes,
            CreditNoteNumber: input.creditNoteNumber,
            Reference: input.type === 'ACCRECCREDIT' ? input.reference : undefined,
            CurrencyCode: input.currencyCode,
            BrandingThemeID: input.brandingThemeId,
            LineItems: input.lineItems,
          },
        ],
      },
      signal,
    });
  },
});

const allocateCreditNoteInput = z.object({
  ...tenant,
  creditNoteId: z.string().min(1),
  invoiceId: z.string().min(1),
  amount: z.number(),
  date: date.optional(),
});

export const allocateCreditNote = defineAction({
  ...apiDefaults,
  slug: 'allocateCreditNote',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'allocated a Xero credit note'
      : `allocated ${calls.length} Xero credit notes`,
  label: 'Allocate credit note',
  description: 'Allocate a credit note to an invoice.',
  input: allocateCreditNoteInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: `/CreditNotes/${input.creditNoteId}/Allocations`,
      method: 'POST',
      body: {
        Allocations: [
          { Invoice: { InvoiceID: input.invoiceId }, Amount: input.amount, Date: input.date },
        ],
      },
      signal,
    });
  },
});

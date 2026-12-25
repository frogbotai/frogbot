import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { accountingRequest, type XeroClient } from '../client.js';
import { apiDefaults, defineAction } from '../define.js';
import { equals } from '../filter.js';
import { date, lineAmountType, lineItem, tenant } from '../schemas.js';
import { lookupAction } from './lookup.js';

const createOrUpdateInvoiceInput = z.object({
  ...tenant,
  invoiceId: z.string().optional(),
  contactId: z.string().optional(),
  name: z.string().min(1),
  email: z.string().email().optional(),
  lineItem: lineItem,
  date: date.optional(),
  dueDate: date,
  reference: z.string().optional(),
  status: z.enum(['DRAFT', 'SUBMITTED', 'AUTHORISED', 'DELETED', 'VOIDED']),
});

export const createOrUpdateInvoice = defineAction({
  ...apiDefaults,
  slug: 'createOrUpdateInvoice',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `saved a Xero invoice for ${name}`,
          'saved a Xero invoice',
        )
      : `saved ${calls.length} Xero invoices`,
  label: 'Create or update invoice',
  description: 'Create or update an accounts-receivable invoice.',
  input: createOrUpdateInvoiceInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: `/Invoices${input.invoiceId ? `/${input.invoiceId}` : ''}`,
      method: 'POST',
      body: {
        Invoices: [
          {
            Type: 'ACCREC',
            Contact: { ContactID: input.contactId, Name: input.name, EmailAddress: input.email },
            LineItems: [input.lineItem],
            Date: input.date,
            DueDate: input.dueDate,
            Reference: input.reference,
            Status: input.status,
          },
        ],
      },
      signal,
    });
  },
});

async function currentLineItems(
  client: XeroClient,
  { tenantId, invoiceId }: { tenantId: string; invoiceId: string },
  signal?: AbortSignal,
) {
  const { Invoices } = await client.request(
    { path: `/Invoices/${invoiceId}`, tenantId, signal },
    z.object({
      Invoices: z
        .array(z.object({ LineItems: z.array(lineItem.passthrough()).default([]) }))
        .min(1),
    }),
  );

  return Invoices[0].LineItems;
}

const updateInvoiceInput = z.object({
  ...tenant,
  invoiceId: z.string().min(1),
  reference: z.string().optional(),
  dueDate: date.optional(),
  invoiceNumber: z.string().optional(),
  brandingThemeId: z.string().optional(),
  url: z.string().url().optional(),
  contactId: z.string().optional(),
  status: z.enum(['DRAFT', 'SUBMITTED', 'AUTHORISED', 'VOIDED', 'DELETED']).optional(),
  sentToContact: z.boolean().default(false),
  replaceAllLineItems: z.boolean().default(false),
  lineItems: z.array(lineItem).optional(),
});

export const updateInvoice = defineAction({
  ...apiDefaults,
  slug: 'updateInvoice',
  summary: ({ calls }) =>
    calls.length === 1 ? 'updated a Xero invoice' : `updated ${calls.length} Xero invoices`,
  label: 'Update sales invoice',
  description: 'Update a sales invoice.',
  input: updateInvoiceInput,
  idempotent: true,
  async run({ input, client, signal }) {
    let lineItems = input.lineItems;

    if (lineItems?.length && !input.replaceAllLineItems) {
      const current = await currentLineItems(client, input, signal);
      const updates = new Map(
        lineItems.filter((item) => item.LineItemID).map((item) => [item.LineItemID, item]),
      );

      const existing = current.map((item) => {
        const update = item.LineItemID ? updates.get(item.LineItemID) : undefined;

        if (item.LineItemID) updates.delete(item.LineItemID);

        return update ? { ...item, ...update } : item;
      });

      const additions = lineItems.filter(
        (item) => !item.LineItemID || updates.has(item.LineItemID),
      );

      lineItems = [...existing, ...additions];
    }

    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: `/Invoices/${input.invoiceId}`,
      method: 'POST',
      body: {
        Invoices: [
          {
            InvoiceID: input.invoiceId,
            Type: 'ACCREC',
            Reference: input.reference,
            DueDate: input.dueDate,
            InvoiceNumber: input.invoiceNumber,
            BrandingThemeID: input.brandingThemeId,
            Url: input.url,
            Contact: input.contactId ? { ContactID: input.contactId } : undefined,
            Status: input.status,
            SentToContact: input.sentToContact,
            LineItems: lineItems,
          },
        ],
      },
      signal,
    });
  },
});

const addInvoiceItemsInput = z.object({
  ...tenant,
  invoiceId: z.string().min(1),
  newLineItems: z.array(lineItem).min(1),
});

export const addInvoiceItems = defineAction({
  ...apiDefaults,
  slug: 'addInvoiceItems',
  summary: ({ calls }) =>
    calls.length === 1
      ? calls[0].input.newLineItems.length === 1
        ? 'added an item to a Xero invoice'
        : `added ${calls[0].input.newLineItems.length} items to a Xero invoice`
      : `added items to ${calls.length} Xero invoices`,
  label: 'Add invoice items',
  description: 'Append items to a sales invoice.',
  input: addInvoiceItemsInput,
  async run({ input, client, signal }) {
    const current = await currentLineItems(client, input, signal);

    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: `/Invoices/${input.invoiceId}`,
      method: 'POST',
      body: {
        Invoices: [{ Type: 'ACCREC', LineItems: [...current, ...input.newLineItems] }],
      },
      signal,
    });
  },
});

const invoiceBase = {
  ...tenant,
  contactId: z.string().min(1),
  lineItem,
  date: date.optional(),
  dueDate: date.optional(),
  lineAmountTypes: lineAmountType.optional(),
  invoiceNumber: z.string().optional(),
  status: z.enum(['DRAFT', 'SUBMITTED', 'AUTHORISED']).default('DRAFT'),
};

const createBillInput = z.object(invoiceBase);

export const createBill = defineAction({
  ...apiDefaults,
  slug: 'createBill',
  summary: ({ calls }) =>
    calls.length === 1 ? 'created a Xero bill' : `created ${calls.length} Xero bills`,
  label: 'Create bill',
  description: 'Create an accounts-payable bill.',
  input: createBillInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/Invoices',
      method: 'POST',
      body: {
        Invoices: [
          {
            Type: 'ACCPAY',
            Contact: { ContactID: input.contactId },
            LineItems: [input.lineItem],
            Date: input.date,
            DueDate: input.dueDate,
            LineAmountTypes: input.lineAmountTypes,
            InvoiceNumber: input.invoiceNumber,
            Status: input.status,
          },
        ],
      },
      signal,
    });
  },
});

const repeatingInput = z.object({
  ...tenant,
  contactId: z.string().min(1),
  schedulePeriod: z.number().int(),
  scheduleUnit: z.enum(['WEEKLY', 'MONTHLY']),
  dueDate: z.number().int(),
  dueDateType: z.enum([
    'OFCURRENTMONTH',
    'OFFOLLOWINGMONTH',
    'DAYSAFTERBILLDATE',
    'DAYSAFTERBILLMONTH',
  ]),
  startDate: date,
  endDate: date.optional(),
  lineAmountTypes: lineAmountType.default('Exclusive'),
  currencyCode: z.string().min(1),
  status: z.enum(['DRAFT', 'AUTHORISED']).default('DRAFT'),
  reference: z.string().optional(),
  brandingThemeId: z.string().optional(),
  approvedForSending: z.boolean().default(false),
  sendCopy: z.boolean().default(false),
  markAsSent: z.boolean().default(false),
  includePdf: z.boolean().default(false),
  lineItems: z.array(lineItem).min(1),
});

export const createRepeatingInvoice = defineAction({
  ...apiDefaults,
  slug: 'createRepeatingInvoice',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'created a Xero repeating invoice'
      : `created ${calls.length} Xero repeating invoices`,
  label: 'Create repeating invoice',
  description: 'Create a repeating sales invoice.',
  input: repeatingInput,
  async run({ input, client, signal }) {
    if (
      input.scheduleUnit === 'WEEKLY' &&
      !['DAYSAFTERBILLDATE', 'OFFOLLOWINGMONTH'].includes(input.dueDateType)
    ) {
      throw new Error('Weekly schedules require DAYSAFTERBILLDATE or OFFOLLOWINGMONTH.');
    }

    if (
      input.scheduleUnit === 'MONTHLY' &&
      !['OFCURRENTMONTH', 'OFFOLLOWINGMONTH'].includes(input.dueDateType)
    ) {
      throw new Error('Monthly schedules require OFCURRENTMONTH or OFFOLLOWINGMONTH.');
    }

    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/RepeatingInvoices',
      method: 'POST',
      body: {
        RepeatingInvoices: [
          {
            Type: 'ACCREC',
            Contact: { ContactID: input.contactId },
            Schedule: {
              Period: input.schedulePeriod,
              Unit: input.scheduleUnit,
              DueDate: input.dueDate,
              DueDateType: input.dueDateType,
              StartDate: input.startDate,
              EndDate: input.endDate,
            },
            LineItems: input.lineItems,
            LineAmountTypes: input.lineAmountTypes,
            CurrencyCode: input.currencyCode,
            Status: input.status,
            Reference: input.reference,
            BrandingThemeID: input.brandingThemeId,
            ApprovedForSending: input.approvedForSending || undefined,
            SendCopy: input.sendCopy || undefined,
            MarkAsSent: input.markAsSent || undefined,
            IncludePDF: input.includePdf || undefined,
          },
        ],
      },
      signal,
    });
  },
});

const sendInvoiceEmailInput = z.object({ ...tenant, invoiceId: z.string().min(1) });

export const sendInvoiceEmail = defineAction({
  slug: 'sendInvoiceEmail',
  summary: ({ calls }) =>
    calls.length === 1 ? 'emailed a Xero invoice' : `emailed ${calls.length} Xero invoices`,
  label: 'Send invoice email',
  description: 'Send a sales invoice by email.',
  input: sendInvoiceEmailInput,
  output: z.object({ success: z.literal(true) }),
  async run({ input, client, signal }) {
    await client.request(
      {
        path: `/Invoices/${input.invoiceId}/Email`,
        method: 'POST',
        tenantId: input.tenantId,
        signal,
      },
      z.null(),
    );

    return { success: true };
  },
});

export const findInvoice = lookupAction(
  'findInvoice',
  'Find invoice',
  'invoices',
  '/Invoices',
  (input) =>
    input.searchBy === 'SEARCH_TERM'
      ? { SearchTerm: input.value, page: input.page ?? 1 }
      : {
          where: equals(
            input.searchBy === 'REFERENCE' ? 'Reference' : 'InvoiceNumber',
            input.value,
          ),
          page: input.page ?? 1,
        },
);

const getInvoiceHistoryInput = z.object({ ...tenant, invoiceId: z.string().min(1) });

export const getInvoiceHistory = defineAction({
  ...apiDefaults,
  slug: 'getInvoiceHistory',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got the history of a Xero invoice'
      : `got the history of ${calls.length} Xero invoices`,
  label: 'Get invoice history',
  description: 'Get invoice history.',
  input: getInvoiceHistoryInput,
  idempotent: true,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: `/Invoices/${input.invoiceId}/History`,
      signal,
    });
  },
});

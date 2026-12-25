import { z } from 'zod';

import { accountingRequest } from '../client.js';
import { apiDefaults, defineAction } from '../define.js';
import { date, lineAmountType, lineItem, tenant } from '../schemas.js';

const createPaymentInput = z.object({
  ...tenant,
  invoiceId: z.string().min(1),
  accountId: z.string().min(1),
  amount: z.number(),
  date,
  reference: z.string().optional(),
  isReconciled: z.boolean().default(false),
});

export const createPayment = defineAction({
  ...apiDefaults,
  slug: 'createPayment',
  summary: ({ calls }) =>
    calls.length === 1 ? 'created a Xero payment' : `created ${calls.length} Xero payments`,
  label: 'Create payment',
  description: 'Apply a payment to an invoice.',
  input: createPaymentInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/Payments',
      method: 'PUT',
      body: {
        Payments: [
          {
            Invoice: { InvoiceID: input.invoiceId },
            Account: { AccountID: input.accountId },
            Amount: input.amount,
            Date: input.date,
            Reference: input.reference,
            IsReconciled: input.isReconciled || undefined,
          },
        ],
      },
      signal,
    });
  },
});

const createBankTransferInput = z.object({
  ...tenant,
  fromBankAccountId: z.string().min(1),
  toBankAccountId: z.string().min(1),
  amount: z.number(),
  date: date.optional(),
  reference: z.string().optional(),
  fromIsReconciled: z.boolean().default(false),
  toIsReconciled: z.boolean().default(false),
});

export const createBankTransfer = defineAction({
  ...apiDefaults,
  slug: 'createBankTransfer',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'created a Xero bank transfer'
      : `created ${calls.length} Xero bank transfers`,
  label: 'Create bank transfer',
  description: 'Transfer between bank accounts.',
  input: createBankTransferInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/BankTransfers',
      method: 'PUT',
      body: {
        BankTransfers: [
          {
            FromBankAccount: { AccountID: input.fromBankAccountId },
            ToBankAccount: { AccountID: input.toBankAccountId },
            Amount: input.amount,
            Date: input.date,
            Reference: input.reference,
            FromIsReconciled: input.fromIsReconciled || undefined,
            ToIsReconciled: input.toIsReconciled || undefined,
          },
        ],
      },
      signal,
    });
  },
});

const createBankTransactionInput = z.object({
  ...tenant,
  type: z.enum(['SPEND', 'RECEIVE']).default('SPEND'),
  contactId: z.string().min(1),
  bankAccountId: z.string().min(1),
  lineItem,
  date: date.optional(),
  reference: z.string().optional(),
  lineAmountTypes: lineAmountType.optional(),
  isReconciled: z.boolean().default(false),
});

export const createBankTransaction = defineAction({
  ...apiDefaults,
  slug: 'createBankTransaction',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'created a Xero bank transaction'
      : `created ${calls.length} Xero bank transactions`,
  label: 'Create bank transaction',
  description: 'Create a spend or receive transaction.',
  input: createBankTransactionInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/BankTransactions',
      method: 'POST',
      body: {
        BankTransactions: [
          {
            Type: input.type,
            Contact: { ContactID: input.contactId },
            BankAccount: { AccountID: input.bankAccountId },
            LineItems: [input.lineItem],
            Date: input.date,
            Reference: input.reference,
            LineAmountTypes: input.lineAmountTypes,
            IsReconciled: input.isReconciled || undefined,
          },
        ],
      },
      signal,
    });
  },
});

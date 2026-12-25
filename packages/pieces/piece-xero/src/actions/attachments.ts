import { pieceFileId, quoted, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { accountingRequest } from '../client.js';
import { apiDefaults, defineAction } from '../define.js';
import { tenant } from '../schemas.js';

const uploadAttachmentInput = z.object({
  ...tenant,
  resourceType: z.enum([
    'Invoices',
    'CreditNotes',
    'PurchaseOrders',
    'Quotes',
    'BankTransfers',
    'BankTransactions',
    'Contacts',
    'Accounts',
    'ManualJournals',
    'Receipts',
    'RepeatingInvoices',
  ]),
  resourceId: z.string().min(1),
  file: pieceFileId,
  fileName: z.string().min(1),
  contentType: z.string().min(1).default('application/octet-stream'),
  includeOnline: z.boolean().default(false),
});

const XERO_ATTACHMENT_LIMIT = 10_000_000;

export const uploadAttachment = defineAction({
  ...apiDefaults,
  slug: 'uploadAttachment',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.fileName,
          (fileName) => `uploaded ${fileName} to Xero`,
          'uploaded an attachment to Xero',
        )
      : `uploaded ${calls.length} attachments to Xero`,
  label: 'Upload attachment',
  description: 'Upload an attachment to a Xero resource.',
  input: uploadAttachmentInput,
  async run({ input, client, req, signal, overrideAccess }) {
    const { data } = await readPieceFile(req, 'Xero', {
      id: input.file,
      overrideAccess,
      maxBytes: XERO_ATTACHMENT_LIMIT,
    });

    const suffix =
      input.includeOnline && ['Invoices', 'CreditNotes'].includes(input.resourceType)
        ? '?IncludeOnline=true'
        : '';

    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: `/${input.resourceType}/${input.resourceId}/Attachments/${encodeURIComponent(input.fileName)}${suffix}`,
      method: 'POST',
      body: new Uint8Array(data),
      headers: { 'Content-Type': input.contentType },
      signal,
    });
  },
});

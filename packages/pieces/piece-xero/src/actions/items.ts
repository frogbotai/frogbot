import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { accountingRequest } from '../client.js';
import { apiDefaults, defineAction } from '../define.js';
import { equals } from '../filter.js';
import { tenant } from '../schemas.js';
import { lookupAction } from './lookup.js';

const createItemInput = z.object({
  ...tenant,
  code: z.string().min(1),
  name: z.string().optional(),
  description: z.string().optional(),
  purchaseDescription: z.string().optional(),
  isSold: z.boolean().default(true),
  isPurchased: z.boolean().default(true),
  salesDetails: z.object({ UnitPrice: z.number() }).optional(),
  purchaseDetails: z.object({ UnitPrice: z.number() }).optional(),
  salesAccountId: z.string().optional(),
  purchaseAccountId: z.string().optional(),
  cogsAccountId: z.string().optional(),
  inventoryAssetAccountId: z.string().optional(),
});

export const createItem = defineAction({
  ...apiDefaults,
  slug: 'createItem',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Xero item ${name}`,
          quoted(calls[0].input.code, (code) => `created Xero item ${code}`, 'created a Xero item'),
        )
      : `created ${calls.length} Xero items`,
  label: 'Create inventory item',
  description: 'Create an inventory item.',
  input: createItemInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/Items',
      method: 'POST',
      body: {
        Code: input.code,
        Name: input.name,
        Description: input.description,
        PurchaseDescription: input.purchaseDescription,
        IsSold: input.isSold,
        IsPurchased: input.isPurchased,
        SalesDetails:
          input.salesDetails || input.salesAccountId
            ? { ...input.salesDetails, AccountID: input.salesAccountId }
            : undefined,
        PurchaseDetails:
          input.purchaseDetails || input.purchaseAccountId || input.cogsAccountId
            ? {
                ...input.purchaseDetails,
                AccountID: input.purchaseAccountId,
                COGSAccountID: input.cogsAccountId,
              }
            : undefined,
        InventoryAssetAccountID: input.inventoryAssetAccountId,
      },
      signal,
    });
  },
});

export const findItem = lookupAction('findItem', 'Find item', 'items', '/Items', (input) => ({
  where: equals(input.searchBy === 'NAME' ? 'Name' : 'Code', input.value),
}));

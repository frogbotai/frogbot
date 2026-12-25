import { z } from 'zod';

import { accountingRequest } from '../client.js';
import { apiDefaults, defineAction } from '../define.js';
import { equals } from '../filter.js';
import { date, lineAmountType, lineItem, tenant } from '../schemas.js';
import { lookupAction } from './lookup.js';

const purchaseOrderInput = z.object({
  ...tenant,
  contactId: z.string().min(1),
  lineItem,
  date: date.optional(),
  deliveryDate: date.optional(),
  lineAmountTypes: lineAmountType.optional(),
  purchaseOrderNumber: z.string().optional(),
  reference: z.string().optional(),
  brandingThemeId: z.string().optional(),
  status: z.enum(['DRAFT', 'SUBMITTED', 'AUTHORISED', 'BILLED', 'DELETED']).default('DRAFT'),
  deliveryAddress: z.string().optional(),
  attentionTo: z.string().optional(),
  telephone: z.string().optional(),
  deliveryInstructions: z.string().optional(),
  expectedArrivalDate: date.optional(),
});

export const createPurchaseOrder = defineAction({
  ...apiDefaults,
  slug: 'createPurchaseOrder',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'created a Xero purchase order'
      : `created ${calls.length} Xero purchase orders`,
  label: 'Create purchase order',
  description: 'Create a purchase order.',
  input: purchaseOrderInput,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: '/PurchaseOrders',
      method: 'POST',
      body: {
        PurchaseOrders: [
          {
            Contact: { ContactID: input.contactId },
            LineItems: [input.lineItem],
            Date: input.date,
            DeliveryDate: input.deliveryDate,
            LineAmountTypes: input.lineAmountTypes,
            PurchaseOrderNumber: input.purchaseOrderNumber,
            Reference: input.reference,
            BrandingThemeID: input.brandingThemeId,
            Status: input.status,
            DeliveryAddress: input.deliveryAddress,
            AttentionTo: input.attentionTo,
            Telephone: input.telephone,
            DeliveryInstructions: input.deliveryInstructions,
            ExpectedArrivalDate: input.expectedArrivalDate,
          },
        ],
      },
      signal,
    });
  },
});

const updatePurchaseOrderInput = z.object({
  ...tenant,
  purchaseOrderId: z.string().min(1),
  status: z.enum(['DRAFT', 'SUBMITTED', 'AUTHORISED', 'BILLED', 'DELETED']).optional(),
  sentToContact: z.boolean().default(false),
  deliveryAddress: z.string().optional(),
  attentionTo: z.string().optional(),
  telephone: z.string().optional(),
  deliveryInstructions: z.string().optional(),
  expectedArrivalDate: date.optional(),
});

export const updatePurchaseOrder = defineAction({
  ...apiDefaults,
  slug: 'updatePurchaseOrder',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'updated a Xero purchase order'
      : `updated ${calls.length} Xero purchase orders`,
  label: 'Update purchase order',
  description: 'Update a purchase order.',
  input: updatePurchaseOrderInput,
  idempotent: true,
  async run({ input, client, signal }) {
    return accountingRequest(client, {
      tenantId: input.tenantId,
      path: `/PurchaseOrders/${input.purchaseOrderId}`,
      method: 'POST',
      body: {
        PurchaseOrders: [
          {
            PurchaseOrderID: input.purchaseOrderId,
            Status: input.status,
            SentToContact: input.sentToContact,
            DeliveryAddress: input.deliveryAddress,
            AttentionTo: input.attentionTo,
            Telephone: input.telephone,
            DeliveryInstructions: input.deliveryInstructions,
            ExpectedArrivalDate: input.expectedArrivalDate,
          },
        ],
      },
      signal,
    });
  },
});

export const findPurchaseOrder = lookupAction(
  'findPurchaseOrder',
  'Find purchase order',
  'purchase orders',
  '/PurchaseOrders',
  (input) => ({
    where: equals(
      input.searchBy === 'REFERENCE' ? 'Reference' : 'PurchaseOrderNumber',
      input.value,
    ),
    page: String(input.page ?? 1),
  }),
);

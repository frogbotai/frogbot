import { z } from 'zod';

export const tenant = { tenantId: z.string().min(1).meta({ label: 'Organization' }) };
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const lineAmountType = z.enum(['Exclusive', 'Inclusive', 'NoTax']);
export const lineItem = z.object({
  Description: z.string().min(1),
  Quantity: z.number().optional(),
  UnitAmount: z.number().optional(),
  AccountCode: z.string().optional(),
  ItemCode: z.string().optional(),
  TaxType: z.string().optional(),
  DiscountRate: z.number().optional(),
  LineItemID: z.string().optional(),
});

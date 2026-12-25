import { z } from 'zod';

export const fieldsSchema = z.record(z.string(), z.unknown());
export const recordSchema = z.looseObject({
  id: z.string(),
  createdTime: z.string().optional(),
  fields: fieldsSchema,
});
export const fieldSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  description: z.string().optional(),
  options: z.unknown().optional(),
});
export const tableSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  primaryFieldId: z.string().optional(),
  fields: z.array(fieldSchema),
  views: z
    .array(z.looseObject({ id: z.string(), name: z.string(), type: z.string().optional() }))
    .optional(),
});
export const baseSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  permissionLevel: z.string().optional(),
  workspaceId: z.string().optional(),
});
export const commentSchema = z.looseObject({
  id: z.string(),
  text: z.string(),
  createdTime: z.string(),
  lastUpdatedTime: z.string().nullable().optional(),
  parentCommentId: z.string().optional(),
});

export const selectionSchema = {
  baseId: z.string().min(1).meta({ label: 'Base' }),
  tableId: z.string().min(1).meta({ label: 'Table' }),
};

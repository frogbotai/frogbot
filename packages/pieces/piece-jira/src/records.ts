import { z } from 'zod';

export const user = z.looseObject({
  accountId: z.string(),
  accountType: z.string().optional(),
  displayName: z.string().optional(),
  emailAddress: z.string().optional(),
  active: z.boolean().optional(),
});

export const issue = z.looseObject({
  id: z.string(),
  key: z.string(),
  self: z.string().optional(),
  fields: z.record(z.string(), z.unknown()).optional(),
});

export const comment = z.looseObject({
  id: z.string(),
  author: user.optional(),
  body: z.unknown(),
  renderedBody: z.string().optional(),
  created: z.string().optional(),
  updated: z.string().optional(),
});

export const attachment = z.looseObject({
  id: z.union([z.string(), z.number()]).transform(String),
  filename: z.string(),
  mimeType: z.string().optional(),
  size: z.number().optional(),
  created: z.string().optional(),
  author: user.optional(),
  content: z.string().optional(),
});

export const success = z.object({ success: z.literal(true) });

/** A linked-issue reference: `{ id }` for a numeric id, `{ key }` for a key. */
export function issueRef(value: string) {
  return /^\d+$/.test(value) ? { id: value } : { key: value };
}

export function issuePath(value: string, rest = '') {
  return `/issue/${encodeURIComponent(value)}${rest}`;
}

const changeValue = z
  .unknown()
  .transform((value) => (typeof value === 'string' ? value : null))
  .optional();

export const changelogItem = z.looseObject({
  field: z.string(),
  fieldId: z.string().optional(),
  from: changeValue,
  fromString: changeValue,
  to: changeValue,
  toString: changeValue,
});

export const changeHistory = z.looseObject({
  id: z.string(),
  author: user.optional(),
  created: z.string(),
  items: z.array(changelogItem),
});

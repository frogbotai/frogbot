import { z } from 'zod';

export const user = z.looseObject({
  id: z.string(),
  displayName: z.string().nullish(),
  mail: z.string().nullish(),
  userPrincipalName: z.string().nullish(),
});

export const member = z.looseObject({
  id: z.string(),
  displayName: z.string().nullish(),
  email: z.string().nullish(),
  userId: z.string().nullish(),
});

export const channel = z.looseObject({
  id: z.string(),
  displayName: z.string(),
  description: z.string().nullish(),
  createdDateTime: z.string().nullish(),
  membershipType: z.string().nullish(),
  isArchived: z.boolean().nullish(),
});

export const message = z.looseObject({
  id: z.string(),
  createdDateTime: z.string().nullish(),
  lastModifiedDateTime: z.string().nullish(),
  chatId: z.string().nullish(),
  body: z.looseObject({ content: z.string(), contentType: z.string() }),
});

export const chat = z.looseObject({
  id: z.string(),
  topic: z.string().nullish(),
  chatType: z.enum(['oneOnOne', 'group', 'meeting', 'unknownFutureValue']).nullish(),
  createdDateTime: z.string().nullish(),
  lastUpdatedDateTime: z.string().nullish(),
  members: z.array(member).optional(),
});

export const transcript = z.looseObject({ id: z.string(), createdDateTime: z.string().nullish() });
export const recording = z.looseObject({ id: z.string(), createdDateTime: z.string().nullish() });

type GraphPage<T> = {
  value: T[];
  '@odata.nextLink'?: string | undefined;
  '@odata.deltaLink'?: string | undefined;
};

export function page<T>(item: z.ZodType<T>): z.ZodType<GraphPage<T>> {
  return z.looseObject({
    value: z.array(item),
    '@odata.nextLink': z.string().url().optional(),
    '@odata.deltaLink': z.string().url().optional(),
  });
}

export const searchResult = <T extends z.ZodType>(item: T) =>
  z.object({ found: z.boolean(), result: z.array(item) });

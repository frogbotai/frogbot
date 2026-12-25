import { z } from 'zod';

export const notionObject = z
  .object({
    object: z.string(),
    id: z.string(),
  })
  .passthrough();

export const notionPage = notionObject.extend({
  created_time: z.string().optional(),
  last_edited_time: z.string().optional(),
  in_trash: z.boolean().optional(),
  url: z.string().optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
});

export const notionComment = notionObject.extend({
  created_time: z.string(),
  last_edited_time: z.string().optional(),
  discussion_id: z.string().optional(),
  rich_text: z.array(z.unknown()).optional(),
});

export const notionList = z
  .object({
    object: z.literal('list'),
    results: z.array(notionObject),
    has_more: z.boolean(),
    next_cursor: z.string().nullable(),
  })
  .passthrough();

export const pagination = z.object({
  count: z.number(),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
  limit: z.number(),
});

/** One page of results, as every list action returns it. */
export function listResult<T>(data: T[], page: z.output<typeof notionList>, limit: number) {
  return {
    success: true as const,
    data,
    pagination: {
      count: data.length,
      hasMore: page.has_more,
      nextCursor: page.next_cursor,
      limit,
    },
  };
}

const titleProperty = z
  .object({ type: z.literal('title'), title: z.array(z.object({ plain_text: z.string() })) })
  .passthrough();

/** The plain text of a page's title property, or `''` when it has none. */
export function pageTitle(page: z.output<typeof notionObject>) {
  const values = z.record(z.string(), z.unknown()).safeParse(page.properties);
  const title = Object.values(values.data ?? {})
    .map((value) => titleProperty.safeParse(value))
    .find((result) => result.success);

  return title?.data?.title.map(({ plain_text }) => plain_text).join('') ?? '';
}

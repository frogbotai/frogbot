import { z } from 'zod';

import { notionId } from '../config.js';
import { defineAction } from '../define.js';
import { notionList, pageTitle, pagination } from '../schemas.js';

const listPagesOutput = z.object({
  success: z.literal(true),
  data: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      url: z.string().nullable(),
      lastEditedTime: z.string().nullable(),
    }),
  ),
  pagination,
});

const pageMarkdown = z
  .object({
    object: z.literal('page_markdown'),
    id: z.string(),
    markdown: z.string(),
    truncated: z.boolean(),
    unknown_block_ids: z.array(z.string()).default([]),
  })
  .passthrough();

const pageUrlId = /([0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:[?#].*)?$/i;

function pageIdOf(value: string) {
  if (!/^https?:\/\//i.test(value)) return value;

  const id = pageUrlId.exec(value)?.[1];

  if (!id) throw new Error(`No Notion page ID in ${value}.`);

  return id;
}

export const listPages = defineAction({
  slug: 'listPages',
  label: { en: 'List pages' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'listed Notion pages' : `listed Notion pages ${calls.length} times`,
  description:
    'List the pages shared with the connection, newest edit first, with each title and URL. Pass query to match titles.',
  input: z.object({
    query: z.string().optional(),
    limit: z.number().min(1).max(100).default(25),
    cursor: z.string().optional(),
  }),
  output: listPagesOutput,
  idempotent: true,
  async run({ client, input, req }) {
    const result = notionList.parse(
      await client.request({
        method: 'POST',
        path: '/search',
        body: {
          query: input.query || undefined,
          filter: { property: 'object', value: 'page' },
          sort: { direction: 'descending', timestamp: 'last_edited_time' },
          page_size: input.limit,
          start_cursor: input.cursor,
        },
        signal: req.signal ?? undefined,
      }),
    );

    const pages = result.results.filter((item) => item.object === 'page');

    return listPagesOutput.parse({
      success: true,
      data: pages.map((page) => ({
        id: page.id,
        title: pageTitle(page),
        url: typeof page.url === 'string' ? page.url : null,
        lastEditedTime: typeof page.last_edited_time === 'string' ? page.last_edited_time : null,
      })),
      pagination: {
        count: pages.length,
        hasMore: result.has_more,
        nextCursor: result.next_cursor,
        limit: input.limit,
      },
    });
  },
});

export const getPageMarkdown = defineAction({
  slug: 'getPageMarkdown',
  label: { en: 'Get page markdown' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'read a Notion page as markdown'
      : `read ${calls.length} Notion pages as markdown`,
  description:
    'Read a whole page as Notion-flavored markdown. Child pages appear as <page url="...">title</page>; pass that URL as pageId to read one. truncated is true when Notion cut the page short.',
  input: z.object({ pageId: notionId.describe('Page ID or Notion page URL.') }),
  output: pageMarkdown,
  idempotent: true,
  async run({ client, input, req }) {
    const result = await client.request({
      path: `/pages/${pageIdOf(input.pageId)}/markdown`,
      query: { markdown_version: 'v2' },
      signal: req.signal ?? undefined,
    });

    return pageMarkdown.parse(result);
  },
});

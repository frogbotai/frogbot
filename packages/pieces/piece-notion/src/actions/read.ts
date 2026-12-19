import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { notionId } from '../config.js';
import { notionDataSource, propertyIds, resolveDataSource } from '../dataSources.js';
import { defineAction } from '../define.js';
import { buildFilters } from '../filtering.js';
import { notionComment, notionList, notionObject, pageTitle } from '../schemas.js';

const findDatabaseItemOutput = z.object({
  success: z.boolean(),
  results: z.array(notionObject),
});

const blockContentOutput = z.array(notionObject);
const pageCommentsOutput = z.array(notionComment);
const findPageOutput = z.array(notionObject);

export const findDatabaseItem = defineAction({
  slug: 'findDatabaseItem',
  label: { en: 'Find database item' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'searched a Notion database'
      : `searched Notion databases ${calls.length} times`,
  description: 'Find database items by fields.',
  input: z.object({ databaseId: notionId, fields: z.record(z.string(), z.unknown()) }),
  output: findDatabaseItemOutput,
  idempotent: true,
  async run({ client, input, req }) {
    const source = await resolveDataSource({
      client,
      id: input.databaseId,
      signal: req.signal ?? undefined,
    });

    const filters = buildFilters({ source, fields: input.fields, match: 'equals' });

    const result = notionList.parse(
      await client.request({
        method: 'POST',
        path: `/data_sources/${source.id}/query`,
        query: propertyIds(source),
        body: { filter: { and: filters } },
        signal: req.signal ?? undefined,
      }),
    );

    return findDatabaseItemOutput.parse({
      success: result.results.length > 0,
      results: result.results,
    });
  },
});

export const getBlockContent = defineAction({
  slug: 'getBlockContent',
  label: { en: 'Get block content' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'read a Notion page' : `read ${calls.length} Notion pages`,
  description: 'Retrieve page or block children.',
  input: z.object({ parentId: notionId, depth: z.number().int().min(1).default(1) }),
  output: blockContentOutput,
  idempotent: true,
  async run({ client, input, req }) {
    async function children(
      parentId: string,
      depth: number,
    ): Promise<z.output<typeof notionObject>[]> {
      const blocks = await client.listAll({
        path: `/blocks/${parentId}/children`,
        signal: req.signal ?? undefined,
      });

      if (depth === 1) return blocks;

      await Promise.all(
        blocks.map(async (block) => {
          if (block.has_children !== true) return;

          block.children = await children(block.id, depth - 1);
        }),
      );

      return blocks;
    }

    return blockContentOutput.parse(await children(input.parentId, input.depth));
  },
});

export const retrieveDatabase = defineAction({
  slug: 'retrieveDatabase',
  label: { en: 'Retrieve database' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Notion database' : `got ${calls.length} Notion databases`,
  description: "Retrieve a database's data source, with its properties.",
  input: z.object({ databaseId: notionId }),
  output: notionDataSource,
  idempotent: true,
  async run({ client, input, req }) {
    return resolveDataSource({ client, id: input.databaseId, signal: req.signal ?? undefined });
  },
});

export const getPageComments = defineAction({
  slug: 'getPageComments',
  label: { en: 'Get page comments' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got Notion page comments'
      : `got comments on ${calls.length} Notion pages`,
  description: 'Retrieve all comments from a page.',
  input: z.object({ pageId: notionId }),
  output: pageCommentsOutput,
  idempotent: true,
  async run({ client, input, req }) {
    const values = await client.listAll({
      path: '/comments',
      query: { block_id: input.pageId },
      signal: req.signal ?? undefined,
    });

    return pageCommentsOutput.parse(values);
  },
});

export const findPage = defineAction({
  slug: 'findPage',
  label: { en: 'Find page' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(calls[0].input.title, (title) => `searched Notion for ${title}`, 'searched Notion')
      : `searched Notion ${calls.length} times`,
  description: 'Find pages by title.',
  input: z.object({
    title: z.string().min(1),
    exactMatch: z.boolean().default(false),
    limit: z.number().min(1).max(100).default(10),
  }),
  output: findPageOutput,
  idempotent: true,
  async run({ client, input, req }) {
    const pages = await client.listAll({
      path: '/search',
      body: {
        query: input.title,
        filter: { property: 'object', value: 'page' },
        sort: { direction: 'descending', timestamp: 'last_edited_time' },
        page_size: input.limit,
      },
      signal: req.signal ?? undefined,
    });

    const query = input.title.toLowerCase();
    const matches = pages.filter((page) => {
      const value = pageTitle(page).toLowerCase();

      return input.exactMatch ? value === query : value.includes(query);
    });

    return findPageOutput.parse(matches.slice(0, input.limit));
  },
});

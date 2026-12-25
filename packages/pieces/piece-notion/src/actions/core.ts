import { quoted, times } from 'frogbot/pieces';
import { z } from 'zod';

import type { NotionClient } from '../client.js';
import { databaseFields, notionId } from '../config.js';
import { propertyIds, resolveDataSource } from '../dataSources.js';
import { defineAction } from '../define.js';
import { buildFilters } from '../filtering.js';
import { buildProperty, hasValue } from '../properties.js';
import { listResult, notionList, notionObject, notionPage, pagination } from '../schemas.js';

const args = z.object({ databaseId: notionId, fields: databaseFields });
const listOutput = z.object({ success: z.literal(true), data: z.array(notionObject), pagination });

const paragraph = (content: string) => ({
  object: 'block',
  type: 'paragraph',
  paragraph: { rich_text: [{ type: 'text', text: { content } }] },
});

async function properties(
  client: NotionClient,
  databaseId: string,
  fields: Record<string, unknown>,
  signal?: AbortSignal,
) {
  const source = await resolveDataSource({ client, id: databaseId, signal });
  const result: Record<string, unknown> = {};

  Object.entries(fields).forEach(([name, value]) => {
    if (!hasValue(value)) return;

    const property = source.properties[name];
    const built = property ? buildProperty(property.type, value) : undefined;

    if (built) result[name] = built;
  });

  return { source, values: result };
}

export const createDatabaseItem = defineAction({
  slug: 'createDatabaseItem',
  label: { en: 'Create database item' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'created a Notion database item'
      : `created ${calls.length} Notion database items`,
  description: 'Create an item in a database.',
  input: args.extend({ content: z.string().optional() }),
  output: notionPage,
  idempotent: false,
  async run({ client, input, signal }) {
    const { source, values } = await properties(client, input.databaseId, input.fields, signal);

    const result = await client.request({
      method: 'POST',
      path: '/pages',
      body: {
        parent: { type: 'data_source_id', data_source_id: source.id },
        properties: values,
        children: input.content ? [paragraph(input.content)] : [],
      },
      signal,
    });

    return notionPage.parse(result);
  },
});

export const updateDatabaseItem = defineAction({
  slug: 'updateDatabaseItem',
  label: { en: 'Update database item' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'updated a Notion database item'
      : `updated ${calls.length} Notion database items`,
  description: 'Update fields on a database item.',
  input: args.extend({ itemId: notionId }),
  output: notionPage,
  idempotent: true,
  async run({ client, input, signal }) {
    const { values } = await properties(client, input.databaseId, input.fields, signal);

    const result = await client.request({
      method: 'PATCH',
      path: `/pages/${input.itemId}`,
      body: { properties: values },
      signal,
    });

    return notionPage.parse(result);
  },
});

export const createPage = defineAction({
  slug: 'createPage',
  label: { en: 'Create page' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.title,
          (title) => `created Notion page ${title}`,
          'created a Notion page',
        )
      : `created ${calls.length} Notion pages`,
  description: 'Create a child page.',
  input: z.object({
    pageId: notionId,
    title: z.string().optional(),
    content: z.string().optional(),
  }),
  output: notionPage,
  idempotent: false,
  async run({ client, input, signal }) {
    const result = await client.request({
      method: 'POST',
      path: '/pages',
      body: {
        parent: { page_id: input.pageId },
        properties: { title: { title: [{ text: { content: input.title ?? '' } }] } },
        children: input.content ? [paragraph(input.content)] : [],
      },
      signal,
    });

    return notionPage.parse(result);
  },
});

export const appendToPage = defineAction({
  slug: 'appendToPage',
  label: { en: 'Append to page' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'appended to a Notion page' : `appended to ${calls.length} Notion pages`,
  description: 'Append content to a page.',
  input: z.object({ pageId: notionId, content: z.string() }),
  output: notionList,
  idempotent: false,
  async run({ client, input, signal }) {
    const result = await client.request({
      method: 'PATCH',
      path: `/blocks/${input.pageId}/children`,
      body: { children: [paragraph(input.content)] },
      signal,
    });

    return notionList.parse(result);
  },
});

function archive<const TSlug extends string>(slug: TSlug, archived: boolean) {
  return defineAction({
    slug,
    label: { en: archived ? 'Archive database item' : 'Restore database item' },
    summary: ({ calls }) => {
      const verb = archived ? 'archived' : 'restored';

      return calls.length === 1
        ? `${verb} a Notion database item`
        : `${verb} ${calls.length} Notion database items`;
    },
    description: `${archived ? 'Archive' : 'Restore'} a database item.`,
    input: z.object({ databaseId: notionId, itemId: notionId }),
    output: notionPage,
    idempotent: true,
    async run({ client, input, signal }) {
      const result = await client.request({
        method: 'PATCH',
        path: `/pages/${input.itemId}`,
        body: { in_trash: archived },
        signal,
      });

      return notionPage.parse(result);
    },
  });
}

export const archiveDatabaseItem = archive('archiveDatabaseItem', true);
export const restoreDatabaseItem = archive('restoreDatabaseItem', false);

export const listDatabases = defineAction({
  slug: 'listDatabases',
  label: { en: 'List databases' },
  summary: times('listed Notion databases'),
  description:
    'List the databases shared with the connection. Each result is a data source; pass its ID as databaseId to the other database actions.',
  input: z.object({ limit: z.number().min(1).max(100).default(10), cursor: z.string().optional() }),
  output: listOutput,
  idempotent: true,
  async run({ client, input, signal }) {
    const result = notionList.parse(
      await client.request({
        method: 'POST',
        path: '/search',
        body: {
          filter: { value: 'data_source', property: 'object' },
          page_size: input.limit,
          start_cursor: input.cursor,
          sort: { direction: 'descending', timestamp: 'last_edited_time' },
        },
        signal,
      }),
    );

    return listResult(result.results, result, input.limit);
  },
});

export const listDatabasePages = defineAction({
  slug: 'listDatabasePages',
  label: { en: 'List database pages' },
  summary: times('listed Notion database pages'),
  description: 'List pages in a database.',
  input: args
    .partial({ fields: true })
    .extend({ limit: z.number().min(1).max(100).default(10), cursor: z.string().optional() }),
  output: listOutput,
  idempotent: true,
  async run({ client, input, signal }) {
    const source = await resolveDataSource({ client, id: input.databaseId, signal });

    const filters = buildFilters({ source, fields: input.fields ?? {}, match: 'contains' });

    const result = notionList.parse(
      await client.request({
        method: 'POST',
        path: `/data_sources/${source.id}/query`,
        query: propertyIds(source),
        body: {
          page_size: input.limit,
          start_cursor: input.cursor,
          ...(filters.length > 0 ? { filter: { and: filters } } : {}),
        },
        signal,
      }),
    );

    return listResult(result.results, result, input.limit);
  },
});

import { z } from 'zod';

import { notionId } from '../config.js';
import { propertyIds, resolveDataSource } from '../dataSources.js';
import { definePollingTrigger } from '../define.js';
import { notionComment, notionPage } from '../schemas.js';

const notionTimePrecision = 60_000;

const currentMinute = () => Math.floor(Date.now() / notionTimePrecision) * notionTimePrecision;

const between = (time: string | undefined, from: number, to: number) => {
  const at = Date.parse(time ?? '');

  return at >= from && at < to;
};

function databaseTrigger<const TSlug extends string>(
  slug: TSlug,
  timestamp: 'created_time' | 'last_edited_time',
) {
  return definePollingTrigger({
    slug,
    description: `Emit ${timestamp === 'created_time' ? 'new' : 'updated'} database items.`,
    type: 'polling',
    schedule: '*/5 * * * *',
    input: z.object({ databaseId: notionId }),
    output: notionPage,
    sample: { object: 'page', id: 'example' },
    async run({ client, input, cursor, signal }) {
      const now = currentMinute();

      if (typeof cursor !== 'number') return { events: [], cursor: now };

      const filter = { timestamp, [timestamp]: { on_or_after: new Date(cursor).toISOString() } };

      const source = await resolveDataSource({ client, id: input.databaseId, signal });

      const pages = z.array(notionPage).parse(
        await client.listAll({
          path: `/data_sources/${source.id}/query`,
          query: propertyIds(source),
          body: { filter, sorts: [{ timestamp, direction: 'descending' }] },
          signal,
        }),
      );

      const until = timestamp === 'created_time' ? now : Infinity;
      const events = pages.filter((page) => between(page[timestamp], cursor, until));

      return { events, cursor: now };
    },
  });
}

export const newDatabaseItem = databaseTrigger('newDatabaseItem', 'created_time');
export const updatedDatabaseItem = databaseTrigger('updatedDatabaseItem', 'last_edited_time');

export const newComment = definePollingTrigger({
  slug: 'newComment',
  description: 'Emit comments added to a page.',
  type: 'polling',
  schedule: '*/5 * * * *',
  input: z.object({ pageId: notionId }),
  output: notionComment,
  sample: { object: 'comment', id: 'example', created_time: '2026-01-01T00:00:00.000Z' },
  async run({ client, input, cursor, signal }) {
    const now = currentMinute();

    if (typeof cursor !== 'number') return { events: [], cursor: now };

    const comments = z
      .array(notionComment)
      .parse(
        await client.listAll({ path: '/comments', query: { block_id: input.pageId }, signal }),
      );

    const events = comments.filter(({ created_time }) => between(created_time, cursor, now));

    return { events, cursor: now };
  },
});

export const updatedPage = definePollingTrigger({
  slug: 'updatedPage',
  description: 'Emit updated workspace pages.',
  type: 'polling',
  schedule: '*/5 * * * *',
  input: z.object({}),
  output: notionPage,
  sample: { object: 'page', id: 'example' },
  async run({ client, cursor, signal }) {
    const now = currentMinute();

    if (typeof cursor !== 'number') return { events: [], cursor: now };

    const pages = z.array(notionPage).parse(
      await client.listAll({
        path: '/search',
        body: {
          filter: { property: 'object', value: 'page' },
          sort: { timestamp: 'last_edited_time', direction: 'descending' },
        },
        signal,
      }),
    );

    const events = pages.filter((page) => between(page.last_edited_time, cursor, Infinity));

    return { events, cursor: now };
  },
});

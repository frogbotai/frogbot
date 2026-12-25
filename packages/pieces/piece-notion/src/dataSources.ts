import { z } from 'zod';

import { NotionApiError, type NotionClient } from './client.js';

/** A Notion data source: the table that holds a database's properties and pages. */
export const notionDataSource = z
  .object({
    object: z.literal('data_source'),
    id: z.string(),
    properties: z.record(z.string(), z.object({ id: z.string(), type: z.string() }).passthrough()),
  })
  .passthrough();

const database = z
  .object({ data_sources: z.array(z.object({ id: z.string(), name: z.string().optional() })) })
  .passthrough();

export type NotionDataSource = z.output<typeof notionDataSource>;

/**
 * Resolve a data source ID, or the ID of a database with exactly one data source,
 * to the data source.
 */
export async function resolveDataSource({
  client,
  id,
  signal,
}: {
  client: NotionClient;
  id: string;
  signal?: AbortSignal;
}): Promise<NotionDataSource> {
  try {
    return notionDataSource.parse(await client.request({ path: `/data_sources/${id}`, signal }));
  } catch (error) {
    if (!(error instanceof NotionApiError) || (error.status !== 400 && error.status !== 404)) {
      throw error;
    }
  }

  const { data_sources: sources } = database.parse(
    await client.request({ path: `/databases/${id}`, signal }),
  );

  if (sources.length === 0) throw new Error(`Notion database ${id} has no data sources.`);

  if (sources.length > 1) {
    throw new Error(
      `Notion database ${id} has ${sources.length} data sources; pass one of their IDs instead: ${sources.map(({ id: source, name }) => (name ? `${source} (${name})` : source)).join(', ')}.`,
    );
  }

  return notionDataSource.parse(
    await client.request({ path: `/data_sources/${sources[0].id}`, signal }),
  );
}

/** Query a data source's pages with every property, which API 2026-12-01 omits by default. */
export function propertyIds(source: NotionDataSource) {
  return {
    filter_properties: Object.values(source.properties).map(({ id }) => decodeURIComponent(id)),
  };
}

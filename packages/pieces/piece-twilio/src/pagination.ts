import type { TwilioClient } from './client.js';

/** Every item of an account's `resource` list, read page by page from the `key` of each reply. */
export async function listAll<T>(
  client: TwilioClient,
  {
    resource,
    key,
    query,
    signal,
  }: { resource: string; key: string; query?: Record<string, unknown>; signal?: AbortSignal },
): Promise<T[]> {
  const items: T[] = [];
  let path: string | undefined = `/2010-04-01/Accounts/${client.accountSid}/${resource}.json`;
  let pageQuery: Record<string, unknown> | undefined = { PageSize: 1000, ...query };

  while (path) {
    const page: Record<string, unknown> = await client.request({ path, query: pageQuery, signal });

    if (Array.isArray(page[key])) items.push(...(page[key] as T[]));

    path = typeof page.next_page_uri === 'string' ? page.next_page_uri : undefined;
    pageQuery = undefined;
  }

  return items;
}

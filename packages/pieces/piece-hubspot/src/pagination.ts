import { z } from 'zod';

import type { HubSpotClient, HubSpotRequest } from './client.js';

/** The `limit` and `cursor` every paged read takes. */
export const pageInput = {
  limit: z.number().int().min(1).max(100).default(100),
  cursor: z
    .string()
    .min(1)
    .optional()
    .meta({ description: "The previous page's nextCursor. Keep the other inputs the same." }),
};

/** `{ results, nextCursor }`, where `nextCursor` is `null` on the last page. */
export function pageOutput<T extends z.ZodType>(item: T) {
  return z.object({ results: z.array(item), nextCursor: z.string().nullable() });
}

/** HubSpot's `paging` object. Only `next.after` is used; `link` is deprecated. */
export const paging = z
  .object({ next: z.object({ after: z.string() }).optional() })
  .optional()
  .transform((value) => value?.next?.after ?? null);

/** Reads one `{ results, paging }` page and maps `paging.next.after` to `nextCursor`. */
export function cursorPage<T extends z.ZodType>(item: T) {
  return z
    .object({ results: z.array(item), paging })
    .transform(({ results, paging: nextCursor }) => ({ results, nextCursor }));
}

/** Every result of a paged read, for at most `maxPages` pages. */
export async function allResults<T>(
  client: HubSpotClient,
  item: z.ZodType<T>,
  { maxPages = Infinity, ...request }: HubSpotRequest & { maxPages?: number },
): Promise<T[]> {
  const results: T[] = [];
  let after: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const result = await client.request(cursorPage(item), {
      ...request,
      query: { limit: 100, ...request.query, after },
    });

    results.push(...result.results);

    if (!result.nextCursor) break;

    after = result.nextCursor;
  }

  return results;
}

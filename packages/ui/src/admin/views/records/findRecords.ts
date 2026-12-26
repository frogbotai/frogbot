import { appendQuery } from '../cells.js';
import { readViewLoadError } from './useViewRecords.js';

export type FindRecordsProps = {
  api: string;
  collectionSlug: string;
  fetch?: typeof globalThis.fetch;
  /** Payload's REST find parameters: `where`, `sort`, `depth`, `limit` and the rest. */
  query: Record<string, unknown>;
  signal?: AbortSignal;
};

function isCompactList(value: unknown): value is (number | string)[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (item) => typeof item === 'number' || (typeof item === 'string' && !item.includes(',')),
    )
  );
}

function compactLists(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compactLists);
  if (!value || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      (key === 'in' || key === 'not_in') && isCompactList(item)
        ? item.join(',')
        : compactLists(item),
    ]),
  );
}

function filterValues(value: unknown): unknown {
  if (value === null) return 'null';
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(filterValues);
  if (!value || typeof value !== 'object') return value;

  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, filterValues(item)]));
}

/**
 * The REST find for a view, sent as POST with `X-HTTP-Method-Override: GET` so a long
 * `where` never goes in the URL. `in` and `not_in` lists go as one comma-separated value, which the
 * server splits, so a long id list stays under the server's 1000-parameter parse limit. A `null` or
 * a Date in the `where` goes as the text the REST API reads it from.
 */
export async function findRecords<T>({
  api,
  collectionSlug,
  fetch = globalThis.fetch,
  query,
  signal,
}: FindRecordsProps): Promise<T> {
  const params = new URLSearchParams();

  Object.entries(query).forEach(([key, value]) =>
    appendQuery(params, key, compactLists(key === 'where' ? filterValues(value) : value)),
  );

  const response = await fetch(`${api}/${encodeURIComponent(collectionSlug)}`, {
    body: params.toString(),
    credentials: 'include',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-HTTP-Method-Override': 'GET',
    },
    method: 'POST',
    signal,
  });

  if (!response.ok) throw await readViewLoadError(response);

  return (await response.json()) as T;
}

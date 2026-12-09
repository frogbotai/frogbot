import type { ClientCollectionConfig, SanitizedCollectionConfig, Where } from 'payload';
import { mergeListSearchAndWhere } from 'payload/shared';

/** The most ranked index hits one view search ORs into its query. */
export const VIEW_SEARCH_HIT_LIMIT = 1000;

export type BuildViewSearchWhereProps = {
  apiRoute: string;
  collectionConfig: ClientCollectionConfig | SanitizedCollectionConfig;
  fetch?: typeof globalThis.fetch;
  /** The collection's lexical search index, from `pickLexicalIndex`; without it, contains only. */
  index?: string;
  search?: string;
  signal?: AbortSignal;
};

async function fetchHitIds({
  apiRoute,
  collectionConfig,
  fetch = globalThis.fetch,
  index,
  signal,
  text,
}: BuildViewSearchWhereProps & { index: string; text: string }): Promise<(number | string)[]> {
  try {
    const response = await fetch(
      `${apiRoute.replace(/\/+$/, '')}/${encodeURIComponent(collectionConfig.slug)}/search`,
      {
        body: JSON.stringify({
          index,
          limit: VIEW_SEARCH_HIT_LIMIT,
          query: { text },
          select: { id: true },
        }),
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
        signal,
      },
    );

    if (!response.ok) return [];

    const body = (await response.json()) as { hits?: { doc: { id: number | string } }[] };

    return (body.hits ?? []).map(({ doc }) => doc.id);
  } catch (error) {
    if (signal?.aborted) throw error;

    return [];
  }
}

/**
 * The clause a view ANDs into its own query for the search box: "contains" over the collection's
 * searchable fields, as the list does, OR the ids its lexical search index ranks. Without a search,
 * nothing. A failed index request leaves contains alone.
 */
export async function buildViewSearchWhere(
  props: BuildViewSearchWhereProps,
): Promise<Where | undefined> {
  const text = props.search?.trim();

  if (!text) return undefined;

  const contains = mergeListSearchAndWhere({
    collectionConfig: props.collectionConfig,
    search: text,
  });

  const ids = props.index ? await fetchHitIds({ ...props, index: props.index, text }) : [];

  if (!ids.length) return contains;

  return { or: [...(contains.or ?? [contains]), { id: { in: ids } }] };
}

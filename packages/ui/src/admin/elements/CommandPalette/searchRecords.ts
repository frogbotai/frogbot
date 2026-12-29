import * as qs from 'qs-esm';

import { getCardThumbnailURL } from '../../views/cards/thumbnail.js';
import { getPath } from '../../views/cells.js';
import type { PaletteCollection } from './buildPaletteModel.js';

export const RECORD_LIMIT = 5;

export type RecordRequest = {
  init: RequestInit;
  kind: 'contains' | 'index';
  url: string;
};

export type RecordResult = {
  id: number | string;
  /** `admin.useAsSubtitle`'s values, joined; unset when every value is empty or repeats the title. */
  subtitle?: string;
  /** The record's image URL, for a collection with a thumbnail; unset when it has none. */
  thumbnailURL?: string;
  title: string;
};

const SUBTITLE_SEPARATOR = ' · ';
const LIST_SEPARATOR = ', ';

export type BuildRecordRequestsProps = {
  apiRoute: string;
  collection: PaletteCollection;
  text: string;
};

export type SearchCollectionProps = BuildRecordRequestsProps & {
  fetch: typeof globalThis.fetch;
  signal?: AbortSignal;
};

type RecordDoc = Record<string, unknown> & { id: number | string };

type SelectTree = { [key: string]: boolean | SelectTree };

function addSelectPath(select: SelectTree, path: string): SelectTree {
  const [key = '', ...rest] = path.split('.');
  const current = select[key];

  select[key] = rest.length
    ? addSelectPath(typeof current === 'object' ? current : {}, rest.join('.'))
    : true;

  return select;
}

/** Builds a collection's "contains" request and, when it has a lexical index, its index request. */
export function buildRecordRequests({
  apiRoute,
  collection,
  text,
}: BuildRecordRequestsProps): RecordRequest[] {
  const query = text.trim();

  if (!query) return [];

  const base = `${apiRoute.replace(/\/+$/, '')}/${encodeURIComponent(collection.slug)}`;
  const select = [...(collection.subtitleFields ?? []), collection.titleField].reduce(
    addSelectPath,
    structuredClone(collection.thumbnail?.select ?? {}),
  );

  const depth = collection.thumbnail ? 1 : 0;
  const populate = collection.thumbnail?.populate;

  const contains: RecordRequest = {
    init: { method: 'GET' },
    kind: 'contains',
    url: `${base}?${qs.stringify({
      depth,
      limit: RECORD_LIMIT,
      ...(populate ? { populate } : {}),
      select,
      where: { or: collection.searchFields.map((field) => ({ [field]: { like: query } })) },
    })}`,
  };

  if (!collection.index) return [contains];

  return [
    contains,
    {
      init: {
        body: JSON.stringify({
          ...(depth ? { depth } : {}),
          index: collection.index,
          limit: RECORD_LIMIT,
          ...(populate ? { populate } : {}),
          query: { text: query },
          select,
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      },
      kind: 'index',
      url: `${base}/search`,
    },
  ];
}

async function fetchDocs(
  fetch: typeof globalThis.fetch,
  request: RecordRequest,
  signal?: AbortSignal,
): Promise<RecordDoc[]> {
  const response = await fetch(request.url, { ...request.init, signal });

  if (!response.ok) throw new Error(`${request.url} failed with ${response.status}`);

  const body = (await response.json()) as { docs?: RecordDoc[]; hits?: { doc: RecordDoc }[] };

  return request.kind === 'index' ? (body.hits ?? []).map(({ doc }) => doc) : (body.docs ?? []);
}

function toText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (Array.isArray(value)) return value.map(toText).filter(Boolean).join(LIST_SEPARATOR);

  return '';
}

/**
 * A record's second line: each field's text, in order, joined with ` · `; an array's items join
 * with `, `. Empty values add nothing, and a line that repeats the title is dropped.
 */
export function formatSubtitle(
  doc: Record<string, unknown>,
  fields: readonly string[],
  title: string,
): string | undefined {
  const subtitle = fields
    .map((field) => toText(getPath(doc, field)))
    .filter(Boolean)
    .join(SUBTITLE_SEPARATOR);

  if (!subtitle || subtitle.toLowerCase() === title.trim().toLowerCase()) return undefined;

  return subtitle;
}

function toResult(doc: RecordDoc, collection: PaletteCollection): RecordResult {
  const value = doc[collection.titleField];
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const title = text || String(doc.id);
  const subtitle = collection.subtitleFields
    ? formatSubtitle(doc, collection.subtitleFields, title)
    : undefined;

  const thumbnailURL = collection.thumbnail
    ? getCardThumbnailURL(doc, { ...collection.thumbnail, fit: 'cover' })
    : undefined;

  return {
    id: doc.id,
    ...(subtitle ? { subtitle } : {}),
    ...(thumbnailURL ? { thumbnailURL } : {}),
    title,
  };
}

/**
 * Runs a collection's record requests in parallel and merges "contains" matches first, then index
 * hits not already listed, up to the limit. Rejects only when every request fails.
 */
export async function searchCollection({
  fetch,
  signal,
  ...props
}: SearchCollectionProps): Promise<RecordResult[]> {
  const requests = buildRecordRequests(props);

  if (!requests.length) return [];

  const settled = await Promise.allSettled(
    requests.map((request) => fetchDocs(fetch, request, signal)),
  );

  signal?.throwIfAborted();

  const failed = settled.find((result) => result.status === 'rejected');

  if (failed && settled.every((result) => result.status === 'rejected')) throw failed.reason;

  const results = new Map<string, RecordResult>();

  for (const result of settled) {
    if (result.status !== 'fulfilled') continue;

    for (const doc of result.value) {
      const key = String(doc.id);

      if (results.size < RECORD_LIMIT && !results.has(key)) {
        results.set(key, toResult(doc, props.collection));
      }
    }
  }

  return [...results.values()];
}

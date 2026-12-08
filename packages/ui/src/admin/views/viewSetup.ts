import { getPreferences, upsertPreferences } from '@payloadcms/ui/utilities/upsertPreferences';
import type { ListQuery, PayloadRequest, Where } from 'payload';

import { wherePaths } from './List/listEmpty.js';
import { getViewPreferenceKey } from './preferences.js';

/** The query keys a view saves per user: columns, group, page size, sort and filters. */
export const VIEW_SETUP_KEYS = ['columns', 'groupBy', 'limit', 'sort', 'where'] as const;

type SetupKey = (typeof VIEW_SETUP_KEYS)[number];

export type ViewSetup = Partial<Record<SetupKey, unknown>>;

/** A stored view preference: the setup plus whatever else the view keeps, such as hidden columns. */
export type StoredViewPreference = Record<string, unknown>;

/** Whether the URL sets none of the setup keys, so the saved setup applies. */
export function isFreshQuery(query: Record<string, unknown> | undefined): boolean {
  return VIEW_SETUP_KEYS.every((key) => query?.[key] === undefined);
}

export function pickViewSetup(value: Record<string, unknown> | undefined): ViewSetup {
  return Object.fromEntries(
    VIEW_SETUP_KEYS.filter((key) => value?.[key] !== undefined).map((key) => [key, value?.[key]]),
  );
}

/** Whether a page size equals the view's default, so it is not a choice worth saving. */
export function isDefaultLimit(limit: unknown, defaultLimit: number | undefined): boolean {
  return defaultLimit !== undefined && limit !== undefined && Number(limit) === defaultLimit;
}

function withoutDefaultLimit(setup: ViewSetup, defaultLimit: number | undefined): ViewSetup {
  if (!isDefaultLimit(setup.limit, defaultLimit)) return setup;
  const { limit: _limit, ...rest } = setup;

  return rest;
}

/**
 * Merges a URL's setup into a stored view preference. Keys the URL leaves out are kept, except
 * `where`: a URL with other setup keys and no filters means the filters were cleared, and `limit`:
 * a URL at the default page size clears a saved one.
 */
export function mergeViewSetup(
  existing: StoredViewPreference | undefined,
  incoming: ViewSetup,
  defaultLimit?: number,
): StoredViewPreference {
  const {
    limit,
    where: _where,
    ...rest
  } = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};

  const kept = limit === undefined || isDefaultLimit(incoming.limit, defaultLimit) ? {} : { limit };

  return { ...rest, ...kept, ...withoutDefaultLimit(incoming, defaultLimit) };
}

/**
 * Removes a saved page size from a preference, such as Payload's `collection-<slug>`. It reads the
 * row directly: Payload caches preference reads per request, and its list view has already written
 * this row in the same request, so a cached merge would put back what that write changed.
 */
export async function clearStoredLimit(req: PayloadRequest, key: string): Promise<void> {
  if (!req.user) return;
  const { docs } = await req.payload.find({
    collection: 'payload-preferences',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    where: {
      and: [
        { key: { equals: key } },
        { 'user.relationTo': { equals: req.user.collection } },
        { 'user.value': { equals: req.user.id } },
      ],
    },
  });

  const doc = docs[0] as { id: number | string; value?: unknown } | undefined;
  const value = doc?.value;

  if (!doc || !value || typeof value !== 'object' || Array.isArray(value) || !('limit' in value)) {
    return;
  }

  const { limit: _limit, ...rest } = value as StoredViewPreference;

  await req.payload.update({
    id: doc.id,
    collection: 'payload-preferences',
    data: { value: rest },
    depth: 0,
    disableTransaction: true,
    overrideAccess: true,
    user: req.user,
  });
}

/** Payload's error for a filter on a field that doesn't exist or that the user can't read. */
export function isQueryError(error: unknown): error is Error {
  return error instanceof Error && error.name === 'QueryError';
}

type RefusedQuery = { message: string; paths: string[] };

function refusedPaths(error: Error, where: unknown): string[] {
  const data = (error as { data?: unknown }).data;
  const paths = Array.isArray(data)
    ? data.flatMap((item: unknown) =>
        item && typeof item === 'object' && typeof (item as { path?: unknown }).path === 'string'
          ? [(item as { path: string }).path]
          : [],
      )
    : [];

  return paths.length ? [...new Set(paths)] : wherePaths(where);
}

async function queryErrorOf(
  req: PayloadRequest,
  collectionSlug: string,
  where: unknown,
): Promise<RefusedQuery | undefined> {
  if (!where || typeof where !== 'object') return undefined;

  try {
    await req.payload.count({
      collection: collectionSlug,
      overrideAccess: false,
      req,
      where: where as Where,
    });

    return undefined;
  } catch (error) {
    if (isQueryError(error)) return { message: error.message, paths: refusedPaths(error, where) };
    throw error;
  }
}

export async function readViewPreference(
  req: PayloadRequest,
  key: string,
): Promise<StoredViewPreference | undefined> {
  if (!req.user) return undefined;
  const doc = await getPreferences<StoredViewPreference>(
    key,
    req.payload,
    req.user.id,
    req.user.collection,
  );

  return doc?.value && typeof doc.value === 'object' ? doc.value : undefined;
}

/**
 * Reads a view's saved setup and, when the URL sets part of it, saves the URL's setup first.
 * Returns the stored value, the saved setup a fresh visit opens, and the query the view renders
 * with: the URL's own, or the saved setup when the URL sets none. A page size equal to
 * `defaultLimit` is never saved or replayed, so a later change to the default reaches everyone who
 * never picked a different size.
 */
export async function resolveViewSetup({
  checkStoredWhere = false,
  clearRefused = true,
  collectionSlug,
  defaultLimit,
  query,
  req,
  viewSlug,
}: {
  /**
   * Whether to check the stored filter on a URL that sets the setup, as the redirect that
   * announces a refused filter does. A refused one is reported and kept stored, so a repeat render
   * names it too; one that runs is left alone. The URL only asks for the check, so a crafted link
   * can't clear a filter that works.
   */
  checkStoredWhere?: boolean;
  /**
   * Whether a saved filter that no longer applies is also deleted from storage; either way it is
   * left out of the query and reported. A view that announces it keeps it stored and deletes it
   * from the browser once shown: a browser can throw a rendered page away and request it again,
   * as Chrome does to send its Critical-CH hints, and a filter deleted by the lost render would
   * never be announced.
   */
  clearRefused?: boolean;
  collectionSlug: string;
  defaultLimit?: number;
  query: Record<string, unknown>;
  req: PayloadRequest;
  viewSlug: string;
}): Promise<{
  fresh: boolean;
  preference?: StoredViewPreference;
  preferenceKey: string;
  query: ListQuery;
  /** Payload's message when the URL's filter can't run, so the list shows an error in place. */
  queryError?: string;
  /** The fields of a saved filter that no longer applies and was left out, for a notice. */
  refusedWhere?: string[];
  saved: ViewSetup;
}> {
  const preferenceKey = getViewPreferenceKey(collectionSlug, viewSlug);
  const fresh = isFreshQuery(query);

  if (fresh || !req.user) {
    const stored = await readViewPreference(req, preferenceKey);
    const refused =
      fresh && req.user ? await queryErrorOf(req, collectionSlug, stored?.where) : undefined;

    const preference = !refused
      ? stored
      : clearRefused
        ? await upsertPreferences<StoredViewPreference>({
            customMerge: (existing) => mergeViewSetup(existing, {}),
            key: preferenceKey,
            req,
            value: {},
          })
        : mergeViewSetup(stored, {});

    const saved = withoutDefaultLimit(pickViewSetup(preference), defaultLimit);

    return {
      fresh,
      preference,
      preferenceKey,
      query: fresh ? { ...saved, ...query } : query,
      ...(refused ? { refusedWhere: refused.paths } : {}),
      saved,
    };
  }

  const queryError = (await queryErrorOf(req, collectionSlug, query.where))?.message;

  if (queryError !== undefined) {
    if (isDefaultLimit(query.limit, defaultLimit)) await clearStoredLimit(req, preferenceKey);
    const preference = await readViewPreference(req, preferenceKey);

    return {
      fresh,
      preference,
      preferenceKey,
      query,
      queryError,
      saved: withoutDefaultLimit(pickViewSetup(preference), defaultLimit),
    };
  }

  const stored = checkStoredWhere ? await readViewPreference(req, preferenceKey) : undefined;
  const refused =
    stored?.where !== undefined && query.where === undefined
      ? await queryErrorOf(req, collectionSlug, stored.where)
      : undefined;

  const incoming = pickViewSetup(query);
  const preference = await upsertPreferences<StoredViewPreference>({
    customMerge: (existing) => {
      const merged = mergeViewSetup(existing, incoming, defaultLimit);

      return refused && existing?.where !== undefined
        ? { ...merged, where: existing.where }
        : merged;
    },
    key: preferenceKey,
    req,
    value: withoutDefaultLimit(incoming, defaultLimit),
  });

  return {
    fresh,
    preference,
    preferenceKey,
    query,
    ...(refused ? { refusedWhere: refused.paths } : {}),
    saved: withoutDefaultLimit(
      pickViewSetup(refused ? mergeViewSetup(preference, {}) : preference),
      defaultLimit,
    ),
  };
}

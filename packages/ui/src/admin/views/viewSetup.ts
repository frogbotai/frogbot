import { getPreferences, upsertPreferences } from '@payloadcms/ui/utilities/upsertPreferences';
import type { ListQuery, PayloadRequest, Where } from 'payload';

import { wherePaths } from './List/listEmpty.js';
import { getViewPreferenceKey } from './preferences.js';
import {
  type ConfigBase,
  configBase,
  type ConfigKey,
  dropStale,
  isAdjusted,
  staleKeys,
  stampBase,
  type ViewConfigValues,
} from './viewBase.js';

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
  base?: ConfigBase,
): StoredViewPreference {
  const {
    limit,
    where: _where,
    ...rest
  } = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};

  const kept = limit === undefined || isDefaultLimit(incoming.limit, defaultLimit) ? {} : { limit };
  const written = withoutDefaultLimit(incoming, defaultLimit);
  const merged = { ...rest, ...kept, ...written };

  return base ? stampBase(merged, existing, base, Object.keys(written)) : merged;
}

/**
 * Removes keys from a stored preference, such as Payload's `collection-<slug>`. It reads the row
 * directly: Payload caches preference reads per request, and its list view has already written this
 * row in the same request, so a cached merge would put back what that write changed.
 */
export async function clearStoredKeys(
  req: PayloadRequest,
  key: string,
  keys: readonly string[],
): Promise<boolean> {
  if (!req.user || !keys.length) return false;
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

  if (!doc || !value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (!keys.some((name) => name in value)) return false;

  const rest = Object.fromEntries(
    Object.entries(value as StoredViewPreference).filter(([name]) => !keys.includes(name)),
  );

  await req.payload.update({
    id: doc.id,
    collection: 'payload-preferences',
    data: { value: rest },
    depth: 0,
    disableTransaction: true,
    overrideAccess: true,
    user: req.user,
  });

  return true;
}

/** Removes a saved page size from a preference, as {@link clearStoredKeys} does. */
export async function clearStoredLimit(req: PayloadRequest, key: string): Promise<void> {
  await clearStoredKeys(req, key, ['limit']);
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
  config,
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
  /**
   * The view's config value behind each stored key. Given, a stored key whose config changed since
   * it was saved is dropped, and saved keys carry the config's fingerprint in `base`.
   */
  config?: ViewConfigValues;
  defaultLimit?: number;
  query: Record<string, unknown>;
  req: PayloadRequest;
  viewSlug: string;
}): Promise<{
  /** Whether the person's stored setup differs from the view's config, for the "Reset view" button. */
  adjusted: boolean;
  /** The config's fingerprints, for client patches to save with their values. */
  base?: ConfigBase;
  /**
   * The stored keys dropped because the view's config changed since they were saved, leaving out
   * those the URL sets itself.
   */
  dropped?: ConfigKey[];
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
  const fromTab =
    query.viewFilters === '1' &&
    VIEW_SETUP_KEYS.every((key) => key === 'where' || query[key] === undefined);

  const fresh = !fromTab && isFreshQuery(query);
  const base = config ? configBase(config) : undefined;
  const current = (value: StoredViewPreference | undefined) =>
    base ? dropStale(value, base) : value;

  const read = async () => current(await readViewPreference(req, preferenceKey));
  const done = (preference: StoredViewPreference | undefined) => ({
    adjusted: isAdjusted(preference, config ?? {}),
    ...(base ? { base } : {}),
  });

  if (fresh || !req.user) {
    const raw = await readViewPreference(req, preferenceKey);
    const stored = current(raw);
    const dropped = base ? staleKeys(raw, base) : [];
    const refused =
      fresh && req.user ? await queryErrorOf(req, collectionSlug, stored?.where) : undefined;

    const preference = !refused
      ? stored
      : clearRefused
        ? await upsertPreferences<StoredViewPreference>({
            customMerge: (existing) => mergeViewSetup(current(existing), {}, undefined, base),
            key: preferenceKey,
            req,
            value: {},
          })
        : mergeViewSetup(stored, {}, undefined, base);

    const saved = withoutDefaultLimit(pickViewSetup(preference), defaultLimit);

    return {
      ...done(preference),
      ...(dropped.length ? { dropped } : {}),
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
    const preference = await read();

    return {
      ...done(preference),
      fresh,
      preference,
      preferenceKey,
      query,
      queryError,
      saved: withoutDefaultLimit(pickViewSetup(preference), defaultLimit),
    };
  }

  const stored = checkStoredWhere ? await read() : undefined;
  const refused =
    stored?.where !== undefined && query.where === undefined
      ? await queryErrorOf(req, collectionSlug, stored.where)
      : undefined;

  const incoming = pickViewSetup(query);
  let dropped: ConfigKey[] = [];
  const preference = await upsertPreferences<StoredViewPreference>({
    customMerge: (existing) => {
      dropped = base ? staleKeys(existing, base).filter((key) => !(key in incoming)) : [];
      const kept = current(existing);
      const merged = mergeViewSetup(kept, incoming, defaultLimit, base);

      return refused && kept?.where !== undefined ? { ...merged, where: kept.where } : merged;
    },
    key: preferenceKey,
    req,
    value: mergeViewSetup(undefined, incoming, defaultLimit, base),
  });

  const saved = withoutDefaultLimit(
    pickViewSetup(refused ? mergeViewSetup(preference, {}) : preference),
    defaultLimit,
  );

  return {
    ...done(preference),
    ...(dropped.length ? { dropped } : {}),
    fresh,
    preference,
    preferenceKey,
    query: fromTab ? { ...saved, ...query } : query,
    ...(refused ? { refusedWhere: refused.paths } : {}),
    saved,
  };
}

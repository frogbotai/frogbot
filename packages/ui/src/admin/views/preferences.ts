import type { ColumnPreference, ServerFunctionClient } from 'payload';
import { transformColumnsToPreferences } from 'payload/shared';

export type ViewPreferenceValue = Record<string, unknown> & {
  columns?: ColumnPreference[];
};

export type ViewColumnsSource = ColumnPreference[] | string | string[] | undefined;

/** The preference that remembers the view a user last chose for a collection. */
export function getLastViewPreferenceKey(collectionSlug: string): string {
  return `frogbot:collection-view:${collectionSlug}`;
}

export function getViewPreferenceKey(collectionSlug: string, viewSlug: string): string {
  return `collection-${collectionSlug}-view-${viewSlug}`;
}

/**
 * The preference that keeps a view's collapsed groups, apart from its setup so collapsing a group
 * never writes back a stale sort, filter or grouping.
 */
export function getGroupsPreferenceKey(collectionSlug: string, viewSlug: string): string {
  return `${getViewPreferenceKey(collectionSlug, viewSlug)}:groups`;
}

const PREFERENCES_RESET_EVENT = 'frogbot:preferences:reset';

/** Tells what is on screen that the preferences under these keys are deleted. */
export function emitPreferencesReset(keys: string[]): void {
  window.dispatchEvent(new CustomEvent(PREFERENCES_RESET_EVENT, { detail: keys }));
}

/** Calls `run` when the preference is deleted by a reset. Returns the unsubscribe. */
export function onPreferenceReset(key: string, run: () => void): () => void {
  const listen = (event: Event) => {
    if ((event as CustomEvent<string[]>).detail.includes(key)) run();
  };

  window.addEventListener(PREFERENCES_RESET_EVENT, listen);

  return () => window.removeEventListener(PREFERENCES_RESET_EVENT, listen);
}

export function getViewPreferenceUpdate<T extends ViewPreferenceValue>(
  collectionSlug: string,
  viewSlug: string,
  value: T,
): [string, T, true] {
  return [getViewPreferenceKey(collectionSlug, viewSlug), value, true];
}

export function resolveViewColumnPreferences({
  defaultFields,
  preferenceColumns,
  queryColumns,
  useAsTitle,
}: {
  defaultFields?: string[];
  preferenceColumns?: ViewColumnsSource;
  queryColumns?: ViewColumnsSource;
  useAsTitle?: string;
}): ColumnPreference[] {
  const fromQuery = transformColumnsToPreferences(queryColumns);
  if (fromQuery?.length) return fromQuery;
  const fromPreference = transformColumnsToPreferences(preferenceColumns);
  if (fromPreference?.length) return fromPreference;
  const seed = defaultFields?.length ? defaultFields : [useAsTitle ?? 'id'];

  return seed.map((accessor) => ({ accessor, active: true }));
}

export function getViewCardColumns<T extends { accessor: string; active: boolean }>(
  columns: T[] | undefined,
  useAsTitle?: string,
): T[] {
  return (columns ?? []).filter(
    (column) => column.active && Boolean(column.accessor) && column.accessor !== useAsTitle,
  );
}

/** The FrogBot server function that patches the signed-in user's preference. */
export const PATCH_PREFERENCE = 'frogbot-patch-preference';

/** A preference patch: keys set to `null` or `undefined` are removed, the rest are set. */
export type PreferencePatch = Record<string, unknown>;

export type PatchPreferenceArgs = {
  key: string;
  patch: PreferencePatch;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function patchRecord(stored: unknown, patch: PreferencePatch): Record<string, unknown> {
  const next: Record<string, unknown> = isRecord(stored) ? { ...stored } : {};

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === null) delete next[key];
    else next[key] = value;
  }

  return next;
}

/**
 * A stored preference with `patch` applied: keys set to `null` or `undefined` are removed, every
 * other stored key is kept. `base`, the config fingerprints of the stored keys, is patched key by
 * key in the same way, so a patch stamps only the keys it sets.
 */
export function applyPreferencePatch(
  stored: unknown,
  patch: PreferencePatch,
): Record<string, unknown> {
  const { base, ...rest } = patch;
  const next = patchRecord(stored, rest);

  if (!isRecord(base)) return next;

  const nextBase = patchRecord(isRecord(stored) ? stored.base : undefined, base);

  if (Object.keys(nextBase).length) next.base = nextBase;
  else delete next.base;

  return next;
}

const patches = new Map<string, Promise<unknown>>();

/**
 * Sends `patch` to the server, which merges it into the preference stored at that moment, one
 * patch per key at a time. Removed keys travel as `null`.
 */
export function patchPreference({
  key,
  patch,
  serverFunction,
}: PatchPreferenceArgs & { serverFunction: ServerFunctionClient }): Promise<unknown> {
  const args: PatchPreferenceArgs = {
    key,
    patch: Object.fromEntries(Object.entries(patch).map(([name, value]) => [name, value ?? null])),
  };

  const send = () => serverFunction({ name: PATCH_PREFERENCE, args });
  const next = (patches.get(key) ?? Promise.resolve()).then(send, send);

  patches.set(key, next);

  return next;
}

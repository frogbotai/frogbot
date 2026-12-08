/**
 * The stored view keys that follow a key of the view's config. When the developer changes that
 * config key, a person's stored value for it is dropped, so the change reaches them; their other
 * stored keys stay. Column widths and collapsed groups have no config key and are never dropped.
 */
export const CONFIG_KEYS = [
  'columns',
  'groupBy',
  'limit',
  'rowHeight',
  'sort',
  'summary',
  'where',
] as const;

export type ConfigKey = (typeof CONFIG_KEYS)[number];

/** The view's config value behind each stored key, such as `defaultFields` behind `columns`. */
export type ViewConfigValues = Partial<Record<ConfigKey, unknown>>;

/** A fingerprint of each config value, stored as `base` inside the view preference. */
export type ConfigBase = Partial<Record<ConfigKey, string>>;

type Stored = Record<string, unknown>;

function isRecord(value: unknown): value is Stored {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** JSON with object keys sorted, so equal values always print the same. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;

  if (isRecord(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();

    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }

  return JSON.stringify(value ?? null);
}

/** A 32-bit FNV-1a hash of a value's stable JSON, as 8 hex digits. */
export function fingerprint(value: unknown): string {
  let hash = 0x811c9dc5;

  for (const char of stableJson(value)) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }

  return hash.toString(16).padStart(8, '0');
}

export function configBase(values: ViewConfigValues): Required<ConfigBase> {
  return Object.fromEntries(
    CONFIG_KEYS.map((key) => [key, fingerprint(values[key])]),
  ) as Required<ConfigBase>;
}

function storedBase(value: Stored): ConfigBase {
  return isRecord(value.base) ? value.base : {};
}

/** The stored keys whose config changed since they were saved. */
export function staleKeys(value: unknown, base: ConfigBase): ConfigKey[] {
  if (!isRecord(value)) return [];
  const saved = storedBase(value);

  return CONFIG_KEYS.filter(
    (key) => value[key] !== undefined && saved[key] !== undefined && saved[key] !== base[key],
  );
}

/**
 * The stored preference without the keys whose config changed since they were saved. A key saved
 * without a fingerprint counts as matching, so preferences from before fingerprints reset nobody.
 */
export function dropStale<T extends Stored | undefined>(value: T, base: ConfigBase): T {
  if (!isRecord(value)) return value;
  const saved = storedBase(value);
  const stale = staleKeys(value, base);

  if (!stale.length) return value;

  const next: Stored = { ...value };
  const nextBase: ConfigBase = { ...saved };

  for (const key of stale) {
    delete next[key];
    delete nextBase[key];
  }

  return withBase(next, nextBase) as T;
}

function withBase(value: Stored, base: ConfigBase): Stored {
  const { base: _base, ...rest } = value;
  const kept = Object.fromEntries(Object.entries(base).filter(([key]) => rest[key] !== undefined));

  return Object.keys(kept).length ? { ...rest, base: kept } : rest;
}

/**
 * Stamps `written` keys with the current config's fingerprints, keeps the fingerprints of keys
 * left as they were, and drops those of keys no longer stored.
 */
export function stampBase(
  value: Stored,
  previous: unknown,
  base: ConfigBase,
  written: string[],
): Stored {
  const saved = isRecord(previous) ? storedBase(previous) : {};
  const next: ConfigBase = { ...saved };

  for (const key of CONFIG_KEYS) if (written.includes(key)) next[key] = base[key];

  return withBase(value, next);
}

function sortList(value: unknown): unknown {
  if (Array.isArray(value)) return value.length === 1 ? value[0] : value;

  return typeof value === 'string' && value.includes(',') ? value.split(',') : value;
}

function activeColumns(value: unknown): unknown {
  const list: unknown = typeof value === 'string' ? safeParse(value) : value;

  if (!Array.isArray(list)) return list;

  return list.flatMap((column: unknown) => {
    if (typeof column === 'string') return column.startsWith('-') ? [] : [column];
    if (isRecord(column) && typeof column.accessor === 'string') {
      return column.active === false ? [] : [column.accessor];
    }

    return [];
  });
}

function safeParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function hasConditions(where: unknown): boolean {
  if (!isRecord(where)) return false;

  return Object.entries(where).some(([key, value]) =>
    key === 'and' || key === 'or' ? Array.isArray(value) && value.some(hasConditions) : true,
  );
}

/**
 * Whether the person has adjusted the view: a stored key that differs from its config value, or
 * stored column widths. A saved grouping equal to the view's `groupBy` is not an adjustment;
 * ungrouping a view whose config groups it is.
 */
export function isAdjusted(value: unknown, config: ViewConfigValues): boolean {
  if (!isRecord(value)) return false;
  if (isRecord(value.widths) && Object.keys(value.widths).length) return true;

  return CONFIG_KEYS.some((key) => {
    const stored = value[key];

    if (key === 'groupBy' && stored === '') return Boolean(config.groupBy);
    if (stored === undefined || stored === null || stored === '') return false;

    switch (key) {
      case 'columns':
        return stableJson(activeColumns(stored)) !== stableJson(config.columns ?? null);
      case 'sort':
        return stableJson(sortList(stored)) !== stableJson(sortList(config.sort ?? null));
      case 'where':
        return hasConditions(stored);
      case 'summary':
        return isRecord(stored) && Object.keys(stored).length > 0;
      default:
        return stableJson(stored) !== stableJson(config[key] ?? null);
    }
  });
}

type ViewKeys = {
  defaultFields?: unknown;
  defaultSort?: unknown;
  filter?: unknown;
  groupBy?: unknown;
  rowHeight?: unknown;
  summary?: unknown;
};

/**
 * A view's config value behind each stored key. Sort falls back to the collection's `defaultSort`
 * and the page size to the collection's default, which is what the view opens with.
 */
export function viewConfigValues(
  view: ViewKeys,
  collection: { defaultLimit?: number; defaultSort?: unknown },
): ViewConfigValues {
  return {
    columns: view.defaultFields,
    groupBy: view.groupBy,
    limit: collection.defaultLimit,
    rowHeight: view.rowHeight,
    sort: view.defaultSort ?? collection.defaultSort,
    summary: view.summary,
    where: view.filter,
  };
}

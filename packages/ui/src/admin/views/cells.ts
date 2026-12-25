export function toCellData(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const relationship = value as { id?: unknown; relationTo?: unknown; value?: unknown };
  if (relationship.relationTo && relationship.value !== undefined) {
    const relatedValue = relationship.value;

    return {
      relationTo: relationship.relationTo,
      value:
        relatedValue && typeof relatedValue === 'object'
          ? (relatedValue as { id?: unknown }).id
          : relatedValue,
    };
  }

  return relationship.id ?? value;
}

export function getPath(value: Record<string, unknown>, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (current, key) =>
        current && typeof current === 'object'
          ? (current as Record<string, unknown>)[key]
          : undefined,
      value,
    );
}

export function setPath(path: string, value: unknown): Record<string, unknown> {
  const [first, ...rest] = path.split('.');

  return { [first]: rest.reduceRight<unknown>((result, key) => ({ [key]: result }), value) };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Deep-merges objects such as `setPath` results: nested groups merge, and any other later value wins. */
export function mergePaths(...values: Record<string, unknown>[]): Record<string, unknown> {
  return values.reduce<Record<string, unknown>>((earlier, later) => {
    const merged = { ...earlier };

    for (const [key, value] of Object.entries(later)) {
      const before = merged[key];

      merged[key] =
        isPlainObject(before) && isPlainObject(value) ? mergePaths(before, value) : value;
    }

    return merged;
  }, {});
}

/**
 * What to save to put a record at a start and end: `rangePatch({ end, start }, range)`. A view with
 * no end field, or an undefined value, leaves that side out.
 */
export function rangePatch(
  fields: { end?: string; start: string },
  values: { end?: unknown; start?: unknown },
): Record<string, unknown> {
  return mergePaths(
    values.start === undefined ? {} : setPath(fields.start, values.start),
    fields.end && values.end !== undefined ? setPath(fields.end, values.end) : {},
  );
}

export function appendQuery(params: URLSearchParams, key: string, value: unknown): void {
  if (value === undefined || value === null || value === '') return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => appendQuery(params, `${key}[${index}]`, item));

    return;
  }

  if (typeof value === 'object') {
    Object.entries(value as Record<string, unknown>).forEach(([child, item]) =>
      appendQuery(params, `${key}[${child}]`, item),
    );

    return;
  }

  params.set(key, String(value));
}

/** The non-empty string at `path`, such as a record's ISO date; undefined when there is none. */
export function getDatePath(
  row: Record<string, unknown>,
  path: string | undefined,
): string | undefined {
  if (!path) return undefined;
  const value = getPath(row, path);

  return typeof value === 'string' && value ? value : undefined;
}

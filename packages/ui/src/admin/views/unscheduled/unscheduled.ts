/** How many undated records the tray loads at a time. */
export const UNSCHEDULED_PAGE = 25;

const GROUP_PREVIEW = 5;

/**
 * Records with no date: `start` missing, and `end` missing too when the view has one, since a
 * record with only an end shows on its end day.
 */
export function unscheduledWhere({
  end,
  start,
}: {
  end?: string;
  start: string;
}): Record<string, unknown> {
  const missing = (path: string) => ({
    or: [{ [path]: { exists: false } }, { [path]: { equals: null } }],
  });

  return end ? { and: [missing(start), missing(end)] } : missing(start);
}

/** The count beside the tray button's word: nothing at zero, then "(3)", capped at "(99+)". */
export function trayCount(count: number | undefined): string | undefined {
  if (!count) return undefined;

  return `(${count > 99 ? '99+' : count})`;
}

/**
 * Splits tray rows into their groups, in the order the groups come, each cut to a preview
 * unless it's open. Rows whose group isn't listed go last, under the no-value group.
 */
export function groupTrayRows<T>({
  groupOf,
  groups,
  open,
  rows,
}: {
  groupOf: (row: T) => string;
  groups: { key: string; label: string }[];
  open: string[];
  rows: T[];
}): { hidden: number; key: string; label: string; rows: T[] }[] {
  const byKey = new Map<string, T[]>();

  for (const row of rows) {
    const key = groupOf(row);
    byKey.set(key, [...(byKey.get(key) ?? []), row]);
  }

  const known = new Set(groups.map((group) => group.key));
  const ordered = [
    ...groups,
    ...[...byKey.keys()].filter((key) => !known.has(key)).map((key) => ({ key, label: key })),
  ];

  return ordered.flatMap(({ key, label }) => {
    const all = byKey.get(key) ?? [];
    if (!all.length) return [];
    const shown = open.includes(key) ? all : all.slice(0, GROUP_PREVIEW);

    return [{ hidden: all.length - shown.length, key, label, rows: shown }];
  });
}

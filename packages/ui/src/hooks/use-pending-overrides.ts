'use client';

import { useEffect, useRef, useState } from 'react';

export type PendingOverrides<V> = {
  /** The value each record shows while its change saves, by record id. */
  overrides: Record<string, V>;
  /**
   * Shows `value` for `id` at once and runs `save`. The value wins over incoming data until this
   * record's own save settles: a failure drops it, a success drops it once the incoming data holds
   * it or the data next changes. A later change for the same record replaces it, so the first of
   * two quick changes settling never drops the second.
   */
  run: (id: string, value: V, save: () => Promise<void> | void) => Promise<boolean>;
};

/**
 * Optimistic values per record for a board, calendar or timeline: what was dropped stays where it
 * was dropped, whatever refetches land while its save runs, and never blinks back.
 */
export function usePendingOverrides<T, V>({
  getId,
  items,
  matches,
}: {
  getId: (item: T) => string;
  items: T[];
  /** Whether an incoming item already shows the value. */
  matches: (item: T, value: V) => boolean;
}): PendingOverrides<V> {
  const [overrides, setOverrides] = useState<Record<string, V>>({});
  const tokens = useRef(new Map<string, number>());
  const settled = useRef(new Set<string>());
  const latest = useRef({ getId, items, matches });

  latest.current = { getId, items, matches };

  const drop = (ids: string[]) =>
    setOverrides((current) =>
      ids.some((id) => id in current)
        ? Object.fromEntries(Object.entries(current).filter(([id]) => !ids.includes(id)))
        : current,
    );

  useEffect(() => {
    if (!settled.current.size) return;

    const ids = [...settled.current];

    settled.current.clear();
    drop(ids);
  }, [items]);

  const run = async (id: string, value: V, save: () => Promise<void> | void) => {
    const token = (tokens.current.get(id) ?? 0) + 1;

    tokens.current.set(id, token);
    settled.current.delete(id);
    setOverrides((current) => ({ ...current, [id]: value }));

    const saved = await new Promise<Promise<void> | void>((resolve) => resolve(save())).then(
      () => true,
      () => false,
    );

    if (tokens.current.get(id) !== token) return saved;

    tokens.current.delete(id);

    const item = latest.current.items.find((candidate) => latest.current.getId(candidate) === id);

    if (!saved || (item && latest.current.matches(item, value))) drop([id]);
    else settled.current.add(id);

    return saved;
  };

  return { overrides, run };
}

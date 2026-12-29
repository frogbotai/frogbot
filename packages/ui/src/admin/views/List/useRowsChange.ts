'use client';

import { type RefObject, useEffect } from 'react';

/**
 * Runs `update` now and whenever the list's rows change, such as when a refresh swaps the table.
 * `update` must be stable.
 */
export function useRowsChange(
  containerRef: RefObject<HTMLElement | null>,
  update: (container: HTMLElement) => void,
): void {
  useEffect(() => {
    const container = containerRef.current;

    if (!container) return undefined;

    update(container);

    const observer = new MutationObserver(() => update(container));

    observer.observe(container, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [containerRef, update]);
}

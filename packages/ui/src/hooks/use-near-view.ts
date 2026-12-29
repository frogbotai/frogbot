'use client';

import { useEffect, useState } from 'react';

/**
 * Turns `near` true once the element given `ref` comes within 400px of what `root` shows, and keeps
 * it true, so a long list draws an item only when someone is about to see it.
 */
export function useNearView<T extends Element>(root: Element | null) {
  const [node, setNode] = useState<T | null>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (!node || near || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (records) => {
        if (records.some((record) => record.isIntersecting)) setNear(true);
      },
      { root, rootMargin: '400px' },
    );

    observer.observe(node);

    return () => observer.disconnect();
  }, [near, node, root]);

  return { near, ref: setNode };
}

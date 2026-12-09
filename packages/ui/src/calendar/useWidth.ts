'use client';

import { useLayoutEffect, useRef, useState } from 'react';

/** An element's width in px, kept current with a ResizeObserver; `undefined` until measured. */
export function useWidth<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  const [width, setWidth] = useState<number | undefined>();

  useLayoutEffect(() => {
    const node = ref.current;

    if (!node) return;

    const measure = () => {
      const px = node.getBoundingClientRect().width;

      if (px > 0) setWidth(px);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(measure);

    observer.observe(node);

    return () => observer.disconnect();
  }, []);

  return { ref, width };
}

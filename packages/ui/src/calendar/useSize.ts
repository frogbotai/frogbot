'use client';

import { useLayoutEffect, useRef, useState } from 'react';

/** Measures an element's width or client height and follows it as it resizes. */
export function useSize(axis: 'height' | 'width', fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<number | null>(null);

  useLayoutEffect(() => {
    const node = ref.current;

    if (!node) return;

    const measure = () => {
      const px = axis === 'width' ? node.getBoundingClientRect().width : node.clientHeight;

      if (px > 0) setSize(px);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(measure);

    observer.observe(node);

    return () => observer.disconnect();
  }, [axis]);

  return { measured: size !== null, ref, size: size ?? fallback };
}

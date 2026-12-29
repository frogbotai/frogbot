'use client';

import { type RefObject, useLayoutEffect } from 'react';

const HEADER_HEIGHT_PROPERTY = '--app-header-height';

let lastHeight: string | undefined;

/**
 * Keeps the header's height on the page layout as `--app-header-height`, starting from the height
 * the last page had. Payload clears and sets that property on `<html>` each time a page replaces
 * another, and without a value of its own here every element on the page is restyled both times.
 */
export function useHeaderHeight(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const layout = ref.current?.closest<HTMLElement>('.template-default');
    const header = layout?.querySelector<HTMLElement>('.app-header');

    if (!layout || !header) return;

    if (lastHeight) layout.style.setProperty(HEADER_HEIGHT_PROPERTY, lastHeight);

    const observer = new ResizeObserver(() => {
      lastHeight = `${header.offsetHeight}px`;

      if (layout.style.getPropertyValue(HEADER_HEIGHT_PROPERTY) !== lastHeight) {
        layout.style.setProperty(HEADER_HEIGHT_PROPERTY, lastHeight);
      }
    });

    observer.observe(header);

    return () => observer.disconnect();
  }, [ref]);
}

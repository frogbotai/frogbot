'use client';

import { createContext, use, useEffect, useState } from 'react';

/**
 * Below this many pixels a view's container counts as a phone: views switch to their phone
 * layout. A phone in landscape (844 px) leaves the view about 570 px beside the sidebar, which
 * stays a desktop layout.
 */
export const PHONE_VIEW_WIDTH = 560;

/** Whether a view's container is phone-narrow or wider. */
export type ViewWidth = 'phone' | 'wide';

/** The width class of the view around the caller, from `CollectionViewFrame`. */
export const ViewWidthContext = createContext<undefined | ViewWidth>(undefined);

/**
 * Measures a view container and says whether it is phone-narrow. It follows the container, not
 * the device, so a narrow pane on a desktop gets the phone layout too and a phone turned to
 * landscape gets the desktop one. Returns the width, `undefined` until the first measure, and a
 * callback ref for the container, so a container that mounts later is measured too.
 */
export function useMeasuredViewWidth(): [
  undefined | ViewWidth,
  (element: HTMLElement | null) => void,
] {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState<undefined | ViewWidth>();

  useEffect(() => {
    if (!element) return;

    const measure = () =>
      setWidth(element.getBoundingClientRect().width < PHONE_VIEW_WIDTH ? 'phone' : 'wide');

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(element);

    return () => observer.disconnect();
  }, [element]);

  return [width, setElement];
}

/** The width class of the surrounding view: `phone` below 560 px, `wide` above, `undefined` before it is measured. */
export function useViewWidth(): undefined | ViewWidth {
  return use(ViewWidthContext);
}

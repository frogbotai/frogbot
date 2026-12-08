'use client';

import { createContext, type RefObject, use, useEffect, useState } from 'react';

/** Below this many pixels a view's container counts as a phone: views switch to their phone layout. */
export const PHONE_VIEW_WIDTH = 640;

/** Whether a view's container is phone-narrow or wider. */
export type ViewWidth = 'phone' | 'wide';

/** The width class of the view around the caller, from `CollectionViewFrame`. */
export const ViewWidthContext = createContext<undefined | ViewWidth>(undefined);

/**
 * Measures a view container and says whether it is phone-narrow. It follows the container, not
 * the device, so a narrow pane on a desktop gets the phone layout too and a phone turned to
 * landscape gets the desktop one. `undefined` until the first measure.
 */
export function useMeasuredViewWidth(ref: RefObject<HTMLElement | null>): undefined | ViewWidth {
  const [width, setWidth] = useState<undefined | ViewWidth>();

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    const measure = () =>
      setWidth(element.getBoundingClientRect().width < PHONE_VIEW_WIDTH ? 'phone' : 'wide');

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(element);

    return () => observer.disconnect();
  }, [ref]);

  return width;
}

/** The width class of the surrounding view: `phone` below 640 px, `wide` above, `undefined` before it is measured. */
export function useViewWidth(): undefined | ViewWidth {
  return use(ViewWidthContext);
}

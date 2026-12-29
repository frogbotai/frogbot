'use client';

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { clampPanelWidth } from './config.js';
import { PANEL_VIEW_MIN, type PanelLayout, panelLayout } from './panelLayout.js';

/**
 * Where the panel sits beside the view: a sheet on phones, otherwise pushing the view narrower
 * while it keeps 720 px, else floating over its right side. The view's width is measured as it
 * and the window resize. The width shown is the saved width clamped to leave the view 360 px;
 * the saved width itself is unchanged. The view gets `collection-view--panel-open` while the
 * panel pushes it and `collection-view--panel-overlay` otherwise.
 */
export function usePanelPlacement({
  embedded,
  phone,
  shown,
  viewRef,
  width,
}: {
  embedded: boolean;
  phone: boolean;
  shown: boolean;
  viewRef: RefObject<HTMLElement | null>;
  width: number;
}): {
  clampToView: (width: number) => number;
  layout: PanelLayout | 'sheet';
  shownWidth: number;
} {
  const [viewWidth, setViewWidth] = useState(0);
  const lastLayout = useRef<PanelLayout | undefined>(undefined);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!shown) lastLayout.current = undefined;
    if (!shown || embedded || !view) return;

    const measure = () => setViewWidth(view.getBoundingClientRect().width);
    const observer = new ResizeObserver(measure);

    measure();
    observer.observe(view);

    return () => observer.disconnect();
  }, [embedded, shown, viewRef]);

  const clampToView = (next: number) =>
    clampPanelWidth(next, viewWidth ? viewWidth - PANEL_VIEW_MIN : Infinity);

  const shownWidth = clampToView(width);
  const layout = phone
    ? 'sheet'
    : embedded
      ? 'push'
      : viewWidth
        ? panelLayout(viewWidth, shownWidth, lastLayout.current)
        : 'push';

  useEffect(() => {
    if (layout !== 'sheet' && viewWidth) lastLayout.current = layout;
  }, [layout, viewWidth]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.classList.toggle('collection-view--panel-open', shown && layout === 'push');
    view.classList.toggle('collection-view--panel-overlay', shown && layout !== 'push');
    if (shown) view.style.setProperty('--fb-record-panel-width', `${shownWidth}px`);
  }, [layout, shown, shownWidth, viewRef]);

  useLayoutEffect(() => {
    const view = viewRef.current;

    return () =>
      view?.classList.remove('collection-view--panel-open', 'collection-view--panel-overlay');
  }, [viewRef]);

  return { clampToView, layout, shownWidth };
}

'use client';

import { type RefObject, useEffect, useLayoutEffect, useState } from 'react';

import type { RecordPanelNav } from './types.js';

/** Whether the panel is shown, sliding out, or gone. */
export type PanelPhase = 'closed' | 'closing' | 'open';

const SETTLE_MS = 250;

/**
 * Keeps the panel mounted while it slides out: `closing` from the close until its animation
 * ends, then `closed`. Without `animated`, as inside the chat's side panel, it closes at once.
 */
export function usePanelPhase(open: boolean, animated: boolean) {
  const [phase, setPhase] = useState<PanelPhase>(open ? 'open' : 'closed');

  useLayoutEffect(() => {
    setPhase((last) => (open ? 'open' : animated && last !== 'closed' ? 'closing' : 'closed'));
  }, [animated, open]);

  useEffect(() => {
    if (phase !== 'closing') return;

    const timer = window.setTimeout(() => setPhase('closed'), SETTLE_MS);

    return () => window.clearTimeout(timer);
  }, [phase]);

  const settle = (event: { currentTarget: EventTarget; target: EventTarget }) => {
    if (event.target === event.currentTarget && phase === 'closing') setPhase('closed');
  };

  return { phase: open ? 'open' : phase, settle };
}

/**
 * A still copy of the record leaving the panel, for the slide between a record and the one
 * drilled into: no ids or names, so it never doubles a field of the live form, and inert.
 */
export function copyLayer(layer: HTMLElement, nav: RecordPanelNav, scrollTop: number) {
  const copy = layer.cloneNode(true) as HTMLElement;
  const fields = layer.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
  const copies = copy.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea');

  fields.forEach((field, index) => {
    const twin = copies[index];

    if (twin && twin.type !== 'file') twin.value = field.value;
  });

  for (const element of [copy, ...copy.querySelectorAll<HTMLElement>('[id], [name], [for]')]) {
    element.removeAttribute('id');
    element.removeAttribute('name');
    element.removeAttribute('for');
  }

  copy.className = 'fb-record-panel__copy';
  copy.dataset.nav = nav;
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  copy.style.top = `${-scrollTop}px`;

  return copy;
}

/** Shows `copy` in `body` until its slide ends. */
export function playCopy(body: HTMLElement, copy: HTMLElement) {
  body.prepend(copy);

  copy.addEventListener('animationend', (event) => {
    if (event.target === copy) copy.remove();
  });

  window.setTimeout(() => copy.remove(), SETTLE_MS);
}

/**
 * Keeps the panel's top edge under the app header while the header is on screen, and at the
 * window's top once the page scrolls it away, through `--fb-record-panel-top` with no render.
 */
export function usePinnedTop(panelRef: RefObject<HTMLElement | null>, active: boolean) {
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const header = document.querySelector('.app-header');
    if (!active || !panel || !header) return;

    const update = () => {
      const top = Math.max(0, header.getBoundingClientRect().bottom);

      panel.style.setProperty('--fb-record-panel-top', `${top}px`);
    };

    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });

    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      panel.style.removeProperty('--fb-record-panel-top');
    };
  }, [active, panelRef]);
}

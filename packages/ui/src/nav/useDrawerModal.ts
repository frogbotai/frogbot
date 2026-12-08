'use client';

import { type RefObject, useEffect, useRef } from 'react';

const focusable =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const swipeDistance = 60;

const swipeSlope = Math.tan(Math.PI / 6);

const swallowClick = (event: MouseEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

const focusableIn = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(focusable)].filter(
    (element) => !element.closest('[hidden], [aria-hidden="true"], [inert]'),
  );

export type DrawerModalProps = {
  active: boolean;
  onClose: () => void;
  ref: RefObject<HTMLElement | null>;
  /** The control that opens the drawer; it gets focus back when the opening tap didn't focus it. */
  toggle?: () => HTMLElement | null;
};

/**
 * Makes `ref` a modal while `active`: focuses its first nav link, keeps Tab inside, locks page
 * scroll, closes on Escape or a left swipe, and returns focus to the element that opened it, or
 * to `toggle` when the opening tap left focus on the page, as Safari does.
 */
export function useDrawerModal({ active, onClose, ref, toggle }: DrawerModalProps) {
  const latestClose = useRef(onClose);
  const latestToggle = useRef(toggle);

  useEffect(() => {
    latestClose.current = onClose;
    latestToggle.current = toggle;
  });

  useEffect(() => {
    const drawer = ref.current;

    if (!active || !drawer) return;

    const focused = document.activeElement;

    const opener =
      focused instanceof HTMLElement && focused !== document.body && !drawer.contains(focused)
        ? focused
        : (latestToggle.current?.() ?? null);

    const root = document.documentElement;
    const overflow = root.style.overflow;
    let start: { x: number; y: number } | null = null;

    root.style.overflow = 'hidden';

    const first =
      drawer.querySelector<HTMLElement>('.fb-app-sidebar__nav a[href]') ?? focusableIn(drawer)[0];

    first?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        latestClose.current();

        return;
      }

      if (event.key !== 'Tab') return;

      const items = focusableIn(drawer);
      const head = items[0];
      const tail = items.at(-1);

      if (!head || !tail) return;

      const inside = drawer.contains(document.activeElement);

      if (event.shiftKey && (!inside || document.activeElement === head)) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && (!inside || document.activeElement === tail)) {
        event.preventDefault();
        head.focus();
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      start = { x: event.clientX, y: event.clientY };
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!start) return;

      const dx = event.clientX - start.x;
      const dy = Math.abs(event.clientY - start.y);

      start = null;

      const rtl = getComputedStyle(drawer).direction === 'rtl';
      const distance = rtl ? dx : -dx;

      if (distance < swipeDistance || dy >= distance * swipeSlope) return;

      document.addEventListener('click', swallowClick, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', swallowClick, { capture: true }), 0);
      latestClose.current();
    };

    const onPointerCancel = () => {
      start = null;
    };

    document.addEventListener('keydown', onKeyDown);
    drawer.addEventListener('pointerdown', onPointerDown);
    drawer.addEventListener('pointerup', onPointerUp);
    drawer.addEventListener('pointercancel', onPointerCancel);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      drawer.removeEventListener('pointerdown', onPointerDown);
      drawer.removeEventListener('pointerup', onPointerUp);
      drawer.removeEventListener('pointercancel', onPointerCancel);
      root.style.overflow = overflow;
      const focus = document.activeElement;
      const unclaimed = !focus || focus === document.body || drawer.contains(focus);

      if (opener?.isConnected && unclaimed) opener.focus();
    };
  }, [active, ref]);
}

'use client';

import { type RefObject, useEffect } from 'react';

const HOLD = 500;
const SLOP = 10;
const PHONE = '(max-width: 767px)';

/**
 * Long-pressing a phone row selects it, the way phone lists enter selection mode; the row's
 * checkboxes then show until nothing is selected, and a tap toggles a row instead of opening it.
 * The click that ends the press doesn't open the row: clicks are caught on the window, ahead of the
 * record links' document listener. A press that ends with no click (a slide, a cancelled touch)
 * stops swallowing at the next touch, wherever it lands.
 */
export function usePhoneSelect(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const container = ref.current;

    if (!container || !enabled) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: { x: number; y: number } | undefined;
    let swallow = false;

    const cancel = () => {
      clearTimeout(timer);
      timer = undefined;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!window.matchMedia(PHONE).matches || event.button !== 0) return;

      const row = (event.target as Element | null)?.closest<HTMLTableRowElement>('tbody > tr');
      const box = row?.querySelector<HTMLInputElement>('.cell-_select input[type="checkbox"]');

      if (!row || !box) return;

      start = { x: event.clientX, y: event.clientY };

      timer = setTimeout(() => {
        timer = undefined;
        box.click();
        swallow = true;
        navigator.vibrate?.(10);
      }, HOLD);
    };

    const onAnyPointerDown = () => {
      swallow = false;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!timer || !start) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > SLOP) cancel();
    };

    const onClick = (event: MouseEvent) => {
      if (swallow) {
        swallow = false;
        event.preventDefault();
        event.stopPropagation();

        return;
      }

      const target = event.target as Element | null;
      const row = target?.closest<HTMLTableRowElement>('tbody > tr');

      if (
        !row ||
        !container.contains(row) ||
        !window.matchMedia(PHONE).matches ||
        target?.closest('.cell-_select') ||
        !container.querySelector('.cell-_select input:checked')
      ) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      row.querySelector<HTMLInputElement>('.cell-_select input[type="checkbox"]')?.click();
    };

    const onContextMenu = (event: Event) => {
      if (swallow) event.preventDefault();
    };

    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerup', cancel);
    container.addEventListener('pointercancel', cancel);
    window.addEventListener('pointerdown', onAnyPointerDown, true);
    window.addEventListener('click', onClick, true);
    container.addEventListener('contextmenu', onContextMenu);

    return () => {
      cancel();
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerup', cancel);
      container.removeEventListener('pointercancel', cancel);
      window.removeEventListener('pointerdown', onAnyPointerDown, true);
      window.removeEventListener('click', onClick, true);
      container.removeEventListener('contextmenu', onContextMenu);
    };
  }, [enabled, ref]);
}

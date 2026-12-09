'use client';

import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react';

const THRESHOLD = 4;

/** A tray row being dragged: which record, its title for the pill, and where the pointer is. */
export type TrayDrag = { id: string; title: string; x: number; y: number };

/**
 * A pointer drag out of the Unscheduled tray. A mouse or pen press that travels 4px starts it;
 * `onMove` follows the pointer, release calls `onDrop` and Escape cancels. A touch never drags,
 * so a swipe scrolls the tray and a tap opens the record. `clicked` swallows the click that ends a
 * drag released over its own row, so the row doesn't also open; a drop elsewhere sends the row no
 * click, so nothing is swallowed.
 */
export function useTrayDrag({
  onDrop,
  onMove,
}: {
  onDrop: (drag: TrayDrag) => void;
  onMove?: (drag: TrayDrag | undefined) => void;
}) {
  const [drag, setDrag] = useState<TrayDrag>();
  const dropped = useRef(false);
  const stop = useRef<() => void>(undefined);
  const handlers = useRef({ onDrop, onMove });
  handlers.current = { onDrop, onMove };

  useEffect(() => () => stop.current?.(), []);

  const press = useCallback((id: string, title: string, pointer: PointerEvent) => {
    if (pointer.pointerType === 'touch' || pointer.button !== 0) return;
    const row = pointer.currentTarget;
    const origin = { x: pointer.clientX, y: pointer.clientY };
    let current: TrayDrag | undefined;

    const update = (next: TrayDrag | undefined) => {
      current = next;
      setDrag(next);
      handlers.current.onMove?.(next);
    };

    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      stop.current = undefined;
    };

    const move = (event: globalThis.PointerEvent) => {
      if (!current && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < THRESHOLD) {
        return;
      }

      event.preventDefault();
      update({ id, title, x: event.clientX, y: event.clientY });
    };

    const up = (event: globalThis.PointerEvent) => {
      end();
      if (!current) return;
      dropped.current = event.target instanceof Node && row.contains(event.target);
      const last = { ...current, x: event.clientX, y: event.clientY };
      update(undefined);
      handlers.current.onDrop(last);
    };

    const cancel = () => {
      end();
      if (current) update(undefined);
    };

    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !current) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };

    pointer.preventDefault();
    dropped.current = false;
    stop.current = end;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
  }, []);

  const clicked = useCallback(() => {
    const swallow = dropped.current;
    dropped.current = false;

    return swallow;
  }, []);

  return { clicked, drag, press };
}

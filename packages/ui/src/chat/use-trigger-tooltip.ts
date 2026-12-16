'use client';

import { useRef, useState } from 'react';

/**
 * A tooltip for the trigger of a menu or popover. It stays shut while the menu is open, and when
 * the menu closes and hands focus back to the trigger, so it never covers the menu or the choice
 * just made. Spread `tooltip` on the `Tooltip`, and pass `onCloseAutoFocus` to the menu's content.
 */
export function useTriggerTooltip(menuOpen: boolean) {
  const [open, setOpen] = useState(false);
  const returning = useRef(false);

  if (menuOpen && open) setOpen(false);

  return {
    onCloseAutoFocus: () => {
      returning.current = true;

      queueMicrotask(() => {
        returning.current = false;
      });
    },
    tooltip: {
      onOpenChange: (next: boolean) => setOpen(next && !menuOpen && !returning.current),
      open: open && !menuOpen,
    },
  };
}

'use client';

import './CellPopover.css';

import * as Popover from '@radix-ui/react-popover';
import type { ReactNode } from 'react';

import { PortalTheme } from '../../../../theme/provider.js';

export type CellPopoverProps = {
  /** The cell or control it hangs from: below it, or above when there's no room. */
  cell: HTMLElement;
  children: ReactNode;
  className?: string;
  /** Room it needs below the cell before it flips above, in pixels. */
  flipBelow?: number;
  /** Called on a click outside or Esc; without it, the owner closes the layer itself. */
  onDismiss?: () => void;
  role?: string;
};

/**
 * A layer anchored to a list cell's bottom-left edge, in a portal so the grid's scroll box never
 * clips it, flipped above when the cell sits too low and kept 8 px inside the screen. Focus stays
 * where it is: the cell or its editor keeps the keyboard.
 */
export function CellPopover({
  cell,
  children,
  className,
  flipBelow,
  onDismiss,
  role,
}: CellPopoverProps) {
  const below =
    flipBelow === undefined ||
    window.innerHeight - cell.getBoundingClientRect().bottom >= flipBelow ||
    cell.getBoundingClientRect().top < flipBelow;

  return (
    <Popover.Root onOpenChange={(open) => !open && onDismiss?.()} open>
      <Popover.Anchor virtualRef={{ current: cell }} />
      <Popover.Portal>
        <PortalTheme>
          <Popover.Content
            align="start"
            avoidCollisions
            className={`fb-cell-popover${className ? ` ${className}` : ''}`}
            collisionPadding={8}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onOpenAutoFocus={(event) => event.preventDefault()}
            role={role}
            side={below ? 'bottom' : 'top'}
            sideOffset={2}
          >
            {children}
          </Popover.Content>
        </PortalTheme>
      </Popover.Portal>
    </Popover.Root>
  );
}

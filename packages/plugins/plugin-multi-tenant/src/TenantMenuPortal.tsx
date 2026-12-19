'use client';

import { autoUpdate, computePosition, flip, offset, shift, size } from '@floating-ui/dom';
import { useTheme } from '@frogbotai/ui/admin';
import { type ReactNode, useCallback, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const edge = 16;
const gap = 4;

type TenantMenuPortalProps = {
  appendTo?: HTMLElement;
  children: ReactNode;
  controlElement: HTMLElement | null;
  menuPlacement?: string;
};

const inset = (space: number) => Math.min(edge, Math.max(0, space));

/**
 * Payload's floating select menu, except that a box closer than 16px to the window's edge keeps
 * its menu flush under it instead of pushed inward.
 */
export function TenantMenuPortal({
  appendTo,
  children,
  controlElement,
  menuPlacement,
}: TenantMenuPortalProps) {
  const { theme } = useTheme();
  const menuRef = useRef<HTMLDivElement | null>(null);

  const place = useCallback(async () => {
    const menu = menuRef.current;

    if (!controlElement || !menu) return;

    const { x, y } = await computePosition(controlElement, menu, {
      middleware: [
        offset(gap),
        flip({ padding: edge }),
        shift(({ rects }) => ({
          padding: {
            bottom: edge,
            left: inset(rects.reference.x),
            right: inset(
              document.documentElement.clientWidth - rects.reference.x - rects.reference.width,
            ),
            top: edge,
          },
        })),
        size({
          apply({ availableHeight, elements, rects }) {
            const width = `${Math.floor(rects.reference.width)}px`;

            Object.assign(elements.floating.style, { minWidth: width, width });

            elements.floating.style.setProperty(
              '--rs-floating-menu-max-height',
              `${Math.max(1, Math.floor(availableHeight))}px`,
            );
          },
          padding: edge,
        }),
      ],
      placement: menuPlacement === 'top' ? 'top-start' : 'bottom-start',
      strategy: 'fixed',
    });

    Object.assign(menu.style, { left: `${x}px`, top: `${y}px` });
  }, [controlElement, menuPlacement]);

  const setMenu = useCallback(
    (element: HTMLDivElement | null) => {
      menuRef.current = element;
      void place();
    },
    [place],
  );

  useLayoutEffect(() => {
    const menu = menuRef.current;

    if (!controlElement || !menu) return;

    return autoUpdate(controlElement, menu, () => void place());
  }, [controlElement, place]);

  if (!appendTo || !controlElement) return null;

  return createPortal(
    <div
      className="rs__floating-menu-portal"
      data-theme={theme}
      ref={setMenu}
      style={{ left: 0, position: 'fixed', top: 0, zIndex: 'var(--z-portal-element)' }}
    >
      {children}
    </div>,
    appendTo,
  );
}

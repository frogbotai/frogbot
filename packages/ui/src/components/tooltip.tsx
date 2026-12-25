'use client';

import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import type { ComponentPropsWithRef, FocusEvent, ReactElement, ReactNode } from 'react';
import { useCallback, useId, useMemo, useRef, useState } from 'react';

import { composeRefs } from '../lib/utils.js';
import { PortalTheme } from '../theme/provider.js';

type TooltipSide = 'bottom' | 'left' | 'right' | 'top';

const COLLISION_PADDING = 4;
const SIDE_OFFSET = 3;
const CARET_HEIGHT = 7;

/** Props other than these are passed to `children`, so a tooltip can sit inside another `asChild` trigger. */
export interface TooltipProps extends Omit<
  ComponentPropsWithRef<typeof TooltipPrimitive.Trigger>,
  'asChild' | 'children'
> {
  /** The element the tooltip describes. It must accept a ref and forward hover and focus events. */
  children: ReactElement;
  /** Classes added to the tooltip bubble. */
  contentClassName?: string;
  /** Milliseconds to wait on hover before showing. @default 500 */
  delay?: number;
  /** Never shows the tooltip, keeping `children` mounted as they are. @default false */
  disabled?: boolean;
  /** The tooltip's text or content. */
  label: ReactNode;
  /**
   * Keeps the tooltip centered on `children`: when it can't sit centered on `side`, it moves to this
   * side instead of sliding off-center. Without it, the tooltip flips and slides to stay in view.
   */
  fallbackSide?: TooltipSide;
  /** Called when hover, focus, Escape or a press outside would show or hide the tooltip. */
  onOpenChange?: (open: boolean) => void;
  /** Shows or hides the tooltip yourself, instead of on hover and focus. */
  open?: boolean;
  /** The side of `children` the tooltip prefers; it flips when there isn't room. @default 'top' */
  side?: TooltipSide;
}

function fitsCentered(trigger: DOMRect, bubble: HTMLElement, side: TooltipSide) {
  const gap = SIDE_OFFSET + CARET_HEIGHT + COLLISION_PADDING;
  const { offsetHeight: height, offsetWidth: width } = bubble;
  const centerX = trigger.left + trigger.width / 2;
  const centerY = trigger.top + trigger.height / 2;
  const fitsX =
    centerX - width / 2 >= COLLISION_PADDING &&
    centerX + width / 2 <= window.innerWidth - COLLISION_PADDING;

  const fitsY =
    centerY - height / 2 >= COLLISION_PADDING &&
    centerY + height / 2 <= window.innerHeight - COLLISION_PADDING;

  if (side === 'top') return fitsX && trigger.top - height - gap >= 0;
  if (side === 'bottom') return fitsX && trigger.bottom + height + gap <= window.innerHeight;
  if (side === 'left') return fitsY && trigger.left - width - gap >= 0;

  return fitsY && trigger.right + width + gap <= window.innerWidth;
}

function TooltipCaret() {
  const clip = useId();

  return (
    <svg aria-hidden="true" className="fb-tooltip__caret" height="7" viewBox="0 0 14 7" width="15">
      <clipPath id={clip}>
        <rect height="14" width="15" x="-0.5" y="0.5" />
      </clipPath>
      <path
        className="fb-tooltip__caret-stroke"
        clipPath={`url(#${clip})`}
        d="M0,0 H14 L7.875,6.125 Q7,7 6.125,6.125 Z"
      />
      <path className="fb-tooltip__caret-fill" d="M0,0 H14 L7.875,6.125 Q7,7 6.125,6.125 Z" />
    </svg>
  );
}

/** A tooltip's `onFocus` for a button that code focuses: only keyboard focus shows the tooltip. */
export function showTooltipOnKeyboardFocus(event: FocusEvent<HTMLButtonElement>) {
  if (!event.currentTarget.matches(':focus-visible')) event.preventDefault();
}

/** A label shown beside `children` on hover and keyboard focus, styled like the admin panel's tooltips. */
export function Tooltip({
  children,
  contentClassName,
  delay = 500,
  disabled = false,
  fallbackSide,
  label,
  onOpenChange,
  open,
  ref,
  side = 'top',
  ...triggerProps
}: TooltipProps) {
  const [hovered, setHovered] = useState(false);
  const [placed, setPlaced] = useState(side);
  const trigger = useRef<HTMLButtonElement>(null);
  const triggerRef = useMemo(() => composeRefs(ref, trigger), [ref]);
  const place = useCallback(
    (bubble: HTMLDivElement | null) => {
      if (!bubble || !fallbackSide || !trigger.current) return;

      const rect = trigger.current.getBoundingClientRect();

      setPlaced(fitsCentered(rect, bubble, side) ? side : fallbackSide);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new label resizes the bubble, so it is placed again
    [fallbackSide, label, side],
  );

  return (
    <TooltipPrimitive.Provider delayDuration={delay} disableHoverableContent>
      <TooltipPrimitive.Root
        onOpenChange={(next) => {
          setHovered(next && !disabled);
          onOpenChange?.(next);
        }}
        open={!disabled && (open ?? hovered)}
      >
        <TooltipPrimitive.Trigger asChild ref={triggerRef} {...triggerProps}>
          {children}
        </TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <PortalTheme>
            <TooltipPrimitive.Content
              avoidCollisions={!fallbackSide}
              className={`fb-tooltip${contentClassName ? ` ${contentClassName}` : ''}`}
              collisionPadding={COLLISION_PADDING}
              ref={place}
              side={fallbackSide ? placed : side}
              sideOffset={SIDE_OFFSET}
            >
              {label}
              <TooltipPrimitive.Arrow asChild height={7} width={15}>
                <TooltipCaret />
              </TooltipPrimitive.Arrow>
            </TooltipPrimitive.Content>
          </PortalTheme>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}

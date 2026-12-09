'use client';

import {
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { Popover, PopoverAnchor, PopoverContent } from '../components/popover.js';

const SHOW_DELAY = 400;
const HIDE_DELAY = 100;

type Hover = { anchor: HTMLElement; id: string };

function isFocusVisible(element: HTMLElement): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    return false;
  }
}

/**
 * Hover state for a timeline's bar card: it opens after 400ms of mouse hover, at once when the
 * pointer moves to another bar while a card is open or when a bar gets keyboard focus, and closes
 * 100ms after the pointer leaves, on Esc, on a press, and during a drag. Touch never opens it.
 * Bars point `aria-describedby` at the card only when `hasCard` says one renders.
 */
export function useBarHoverCard({ dragging, hasCard }: { dragging: boolean; hasCard: boolean }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const id = useId();

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const schedule = (next: Hover | null, delay: number) => {
    window.clearTimeout(timer.current);

    if (delay === 0) setHover(next);
    else timer.current = window.setTimeout(() => setHover(next), delay);
  };

  const close = () => schedule(null, 0);

  const barProps = (itemId: string) => ({
    'aria-describedby': hasCard && hover?.id === itemId && !dragging ? id : undefined,
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (event.target === event.currentTarget) close();
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget || !isFocusVisible(event.currentTarget)) return;
      schedule({ anchor: event.currentTarget, id: itemId }, 0);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Escape') close();
    },
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType !== 'mouse' || dragging) return;
      schedule({ anchor: event.currentTarget, id: itemId }, hover ? 0 : SHOW_DELAY);
    },
    onPointerLeave: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse') schedule(null, HIDE_DELAY);
    },
  });

  return { barProps, cardId: id, close, hover: dragging ? null : hover };
}

/** The card itself, anchored to the hovered bar: above it, below near the top edge, 320px at most. */
export function TimelineHoverCard({
  anchor,
  children,
  id,
  onClose,
}: {
  anchor: HTMLElement;
  children: ReactNode;
  id: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLElement>(anchor);

  ref.current = anchor;

  return (
    <Popover onOpenChange={(open) => (open ? undefined : onClose())} open>
      <PopoverAnchor virtualRef={ref} />
      <PopoverContent
        align="start"
        className="frog-timeline__card"
        collisionPadding={8}
        id={id}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onFocusOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
        role="tooltip"
        side="top"
        sideOffset={6}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

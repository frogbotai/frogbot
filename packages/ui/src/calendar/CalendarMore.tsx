'use client';

import { useDndMonitor } from '@dnd-kit/core';
import type { CSSProperties, ReactNode } from 'react';
import { useState } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '../components/popover.js';
import type { CalendarCellEvent, CalendarEvent } from './core/index.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';

/**
 * A "+N" button and the popover it opens: the hidden events of a month day or of a run of folded
 * time-grid chips. The chips drag like the grid's own, and starting a drag closes the popover.
 */
export function CalendarMore<T extends CalendarEvent>({
  canEdit,
  cell,
  cells,
  children,
  dialogLabel,
  heading,
  label,
  layout,
  onOpenDay,
  renderEvent,
  style,
  variant,
}: {
  canEdit: (event: T) => boolean;
  /** The day the events are drawn in, so a drag shifts them by the right amount. */
  cell: string;
  cells: CalendarCellEvent<T>[];
  children: ReactNode;
  /** Names the popover; the visible heading when left out. */
  dialogLabel?: string;
  heading: string;
  /** Names the button, when its text alone doesn't say what it opens. */
  label?: string;
  /** One layout for every chip, or one per event. */
  layout?: CalendarEventLayout | ((event: T) => CalendarEventLayout);
  /** Makes the heading a link to the day. */
  onOpenDay?: () => void;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  style?: CSSProperties;
  /** `chip` is the time grid's "+N" in the free strip; `link` is a month day's "+N more". */
  variant: 'chip' | 'link';
}) {
  const [open, setOpen] = useState(false);

  useDndMonitor({ onDragStart: () => setOpen(false) });

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <button
          aria-label={label}
          className={
            variant === 'chip'
              ? 'frog-calendar__more-chip fb-slide-none'
              : 'frog-calendar__more fb-slide-right-1'
          }
          style={style}
          type="button"
        >
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={dialogLabel ?? heading}
        className="frog-calendar__more-list"
      >
        {onOpenDay ? (
          <button
            className="frog-calendar__more-date frog-calendar__more-date--link fb-slide-right-1"
            onClick={() => {
              setOpen(false);
              onOpenDay();
            }}
            type="button"
          >
            {heading}
          </button>
        ) : (
          <strong className="frog-calendar__more-date">{heading}</strong>
        )}
        {cells.map(({ event }) => (
          <EventChip
            cell={cell}
            disabled={!canEdit(event)}
            dragId={`more:${event.id}:${cell}`}
            event={event}
            key={event.id}
            layout={typeof layout === 'function' ? layout(event) : layout}
            renderEvent={renderEvent}
          />
        ))}
      </PopoverContent>
    </Popover>
  );
}

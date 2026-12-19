'use client';

import { useDroppable } from '@dnd-kit/core';
import { addDays, format } from 'date-fns';
import type { CSSProperties, ReactNode } from 'react';
import { useState } from 'react';

import { type CalendarCellEvent, type CalendarEvent, dayKey } from './core/index.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';
import type { CalendarPlacement } from './useCalendar.js';

const MAX_DOTS = 3;
const BAR: CalendarEventLayout = { variant: 'bar' };
const LINE: CalendarEventLayout = { variant: 'line' };

function CompactCell({
  date,
  dots,
  inMonth,
  label,
  more,
  onSelect,
  placing,
  selected,
  today,
}: {
  date: Date;
  dots: (string | undefined)[];
  inMonth: boolean;
  label: string;
  more: boolean;
  onSelect: () => void;
  placing: boolean;
  selected: boolean;
  today: boolean;
}) {
  const key = format(date, 'yyyy-MM-dd');
  const drop = useDroppable({
    data: {
      slotAt: (): CalendarPlacement => ({
        end: addDays(date, 1).toISOString(),
        key,
        kind: 'day',
        start: date.toISOString(),
      }),
    },
    id: `month-${key}`,
  });

  return (
    <button
      aria-current={today ? 'date' : undefined}
      aria-label={label}
      aria-pressed={selected}
      className={[
        'frog-calendar__compact-cell fb-slide-none',
        !inMonth && 'frog-calendar__month-outside',
        placing && 'frog-calendar__month-cell--placing',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={onSelect}
      ref={drop.setNodeRef}
      type="button"
    >
      <span className="frog-calendar__compact-date">{date.getDate()}</span>
      <span aria-hidden className="frog-calendar__compact-dots">
        {dots.map((color, index) => (
          <span
            className="frog-calendar__compact-dot"
            key={index}
            style={{ '--frog-calendar-event-color': color } as CSSProperties}
          />
        ))}
        {more ? <span className="frog-calendar__compact-more">+</span> : null}
      </span>
    </button>
  );
}

/**
 * Month on a phone (121 rule 2): all seven columns fit, each day shows its number and up to three
 * colored dots (`+` for more), and tapping a day lists its events below the grid.
 */
export function CompactMonth<T extends CalendarEvent>({
  canEdit,
  cellsOn,
  countLabel,
  dayLabel,
  days,
  failed = false,
  fetching = false,
  isBar,
  locale,
  month,
  onOpenDay,
  placing,
  renderEvent,
  timeZone,
  today,
}: {
  canEdit: (event: T) => boolean;
  /** A day's events, bars first, in drawing order. */
  cellsOn: (key: string) => CalendarCellEvent<T>[];
  countLabel?: (count: number) => string;
  dayLabel: (date: Date) => string;
  days: Date[];
  /** The last load failed, so an empty day shows no count of 0. */
  failed?: boolean;
  /** The records are loading, so an empty day shows no count of 0 (701). */
  fetching?: boolean;
  isBar: (event: T) => boolean;
  locale: string;
  /** The shown month, `yyyy-MM`. */
  month: string;
  onOpenDay: (key: string) => void;
  placing: Set<string>;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  timeZone: string;
  today: string | null;
}) {
  const keys = days.map((day) => format(day, 'yyyy-MM-dd'));
  const fallback = today !== null && today.startsWith(month) ? today : `${month}-01`;
  const [picked, setPicked] = useState<{ key: string; month: string } | null>(null);
  const selected = picked?.month === month && keys.includes(picked.key) ? picked.key : fallback;
  const selectedDate = days[keys.indexOf(selected)] ?? days[0];
  const listed = cellsOn(selected).sort(
    (a, b) =>
      Number(isBar(b.event)) - Number(isBar(a.event)) || Date.parse(a.start) - Date.parse(b.start),
  );

  const span = (event: T) => {
    const dates = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone });
    const start = Date.parse(event.start);
    const stop = Date.parse(event.end ?? event.start);
    const end = stop > start ? stop - 60_000 : start;

    return dayKey(start, timeZone) === dayKey(end, timeZone)
      ? null
      : `${dates.format(start)} – ${dates.format(end)}`;
  };

  return (
    <div className="frog-calendar__compact">
      <div className="frog-calendar__compact-grid">
        {days.map((day, index) => {
          const key = keys[index];
          const cells = cellsOn(key);

          return (
            <CompactCell
              date={day}
              dots={cells.slice(0, MAX_DOTS).map(({ event }) => event.color)}
              inMonth={key.startsWith(month)}
              key={key}
              label={dayLabel(day)}
              more={cells.length > MAX_DOTS}
              onSelect={() => setPicked({ key, month })}
              placing={placing.has(key)}
              selected={key === selected}
              today={key === today}
            />
          );
        })}
      </div>
      <section aria-label={dayLabel(selectedDate)} className="frog-calendar__day-list">
        <header className="frog-calendar__day-list-header">
          <button
            className="frog-calendar__more-date frog-calendar__more-date--link fb-slide-right-1"
            onClick={() => onOpenDay(selected)}
            type="button"
          >
            {dayLabel(selectedDate)}
          </button>
          {(fetching || failed) && !listed.length ? null : (
            <span>{countLabel ? countLabel(listed.length) : listed.length}</span>
          )}
        </header>
        {listed.map(({ event }) => {
          const bar = isBar(event);
          const dates = bar ? span(event) : null;

          return (
            <div className="frog-calendar__day-list-row" key={event.id}>
              <EventChip
                cell={selected}
                disabled={!canEdit(event)}
                dragId={`list:${event.id}:${selected}`}
                event={event}
                layout={bar ? BAR : LINE}
                renderEvent={renderEvent}
              />
              {dates ? <span className="frog-calendar__day-list-span">{dates}</span> : null}
            </div>
          );
        })}
      </section>
    </div>
  );
}

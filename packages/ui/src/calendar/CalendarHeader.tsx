'use client';

import { format } from 'date-fns';

import { type CalendarMode, parseCalendarDate } from './core/index.js';

export function CalendarHeader({
  date,
  label,
  mode,
  modes = ['month', 'week', 'day'],
  navigate,
  setMode,
  timeZone = 'UTC',
}: {
  date: string;
  /** Replaces the date label, for views that show a range. */
  label?: string;
  mode: CalendarMode;
  modes?: CalendarMode[];
  navigate: (direction: 'next' | 'previous' | 'today') => void;
  setMode?: (mode: CalendarMode) => void;
  timeZone?: string;
}) {
  const zoned = parseCalendarDate(date, timeZone);
  const title = label ?? format(zoned, mode === 'day' ? 'EEEE, MMMM d, yyyy' : 'MMMM yyyy');

  return (
    <header className="frog-calendar__header">
      <div className="frog-calendar__navigation">
        <button
          aria-label="Previous"
          className="fb-slide-left-1"
          onClick={() => navigate('previous')}
          type="button"
        >
          ‹
        </button>
        <button className="fb-slide-up-1" onClick={() => navigate('today')} type="button">
          Today
        </button>
        <button
          aria-label="Next"
          className="fb-slide-right-1"
          onClick={() => navigate('next')}
          type="button"
        >
          ›
        </button>
      </div>
      <strong>{title}</strong>
      <div className="frog-calendar__modes">
        {modes.map((candidate) => (
          <button
            aria-pressed={candidate === mode}
            key={candidate}
            onClick={() => setMode?.(candidate)}
            type="button"
          >
            {candidate}
          </button>
        ))}
      </div>
    </header>
  );
}

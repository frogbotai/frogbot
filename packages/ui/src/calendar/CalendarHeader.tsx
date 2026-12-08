'use client';

import { format } from 'date-fns';

import { type CalendarMode, parseCalendarDate } from './core/index.js';

const MODE_LABELS: Record<CalendarMode, string> = { day: 'Day', month: 'Month', week: 'Week' };

export function CalendarHeader({
  date,
  label,
  mode,
  modeLabels,
  modes = ['month', 'week', 'day'],
  navigate,
  setMode,
  timeZone = 'UTC',
  todayOutside = false,
}: {
  date: string;
  /** Replaces the date label, for views that show a range. */
  label?: string;
  mode: CalendarMode;
  /** Translated button labels. @default 'Day', 'Week' and 'Month' */
  modeLabels?: Partial<Record<CalendarMode, string>>;
  modes?: CalendarMode[];
  navigate: (direction: 'next' | 'previous' | 'today') => void;
  setMode?: (mode: CalendarMode) => void;
  timeZone?: string;
  /** Marks Today with a dot when today isn't in view, so it's clear the button moves the view. */
  todayOutside?: boolean;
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
        <button
          className={`fb-slide-up-1${todayOutside ? ' frog-calendar__today--away' : ''}`}
          onClick={() => navigate('today')}
          type="button"
        >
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
            {modeLabels?.[candidate] ?? MODE_LABELS[candidate]}
          </button>
        ))}
      </div>
    </header>
  );
}

'use client';

import { format } from 'date-fns';

import { type CalendarMode, parseCalendarDate } from './core/index.js';

/** The header's words, translated by the app; English when left out. */
export type CalendarHeaderLabels = {
  modes?: Partial<Record<string, string>>;
  next?: string;
  previous?: string;
  today?: string;
};

export function CalendarHeader<TMode extends string = CalendarMode>({
  date,
  label,
  labels,
  mode,
  modes = ['month', 'week', 'day'] as TMode[],
  navigate,
  setMode,
  timeZone = 'UTC',
  todayShown = false,
}: {
  date: string;
  /** Replaces the date label, for views that show a range. */
  label?: string;
  labels?: CalendarHeaderLabels;
  mode: TMode;
  modes?: TMode[];
  navigate: (direction: 'next' | 'previous' | 'today') => void;
  setMode?: (mode: TMode) => void;
  timeZone?: string;
  /** Today is already on screen, so the Today button has nothing to do. */
  todayShown?: boolean;
}) {
  const zoned = parseCalendarDate(date, timeZone);
  const title = label ?? format(zoned, mode === 'day' ? 'EEEE, MMMM d, yyyy' : 'MMMM yyyy');

  return (
    <header className="frog-calendar__header">
      <div className="frog-calendar__navigation">
        <button
          aria-label={labels?.previous ?? 'Previous'}
          className="fb-slide-left-1"
          onClick={() => navigate('previous')}
          type="button"
        >
          ‹
        </button>
        <button
          aria-disabled={todayShown || undefined}
          className="frog-calendar__today fb-slide-up-1"
          onClick={() => {
            if (!todayShown) navigate('today');
          }}
          type="button"
        >
          {labels?.today ?? 'Today'}
        </button>
        <button
          aria-label={labels?.next ?? 'Next'}
          className="fb-slide-right-1"
          onClick={() => navigate('next')}
          type="button"
        >
          ›
        </button>
      </div>
      <strong>{title}</strong>
      <div className="frog-calendar__modes" role="group">
        {modes.length > 1
          ? modes.map((candidate) => (
              <button
                aria-pressed={candidate === mode}
                className="fb-slide-none"
                key={candidate}
                onClick={() => setMode?.(candidate)}
                type="button"
              >
                {labels?.modes?.[candidate] ?? candidate}
              </button>
            ))
          : null}
      </div>
    </header>
  );
}

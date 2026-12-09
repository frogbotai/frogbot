'use client';

import { format } from 'date-fns';

import { type CalendarMode, parseCalendarDate } from './core/index.js';

/** The header's words, translated by the app; English when left out. */
export type CalendarHeaderLabels = {
  /** Names the phone header's mode menu. */
  mode?: string;
  /** Each mode's button word; `threeDays` replaces Week's when week draws 3 days. */
  modes?: Partial<Record<string, string>>;
  next?: string;
  previous?: string;
  today?: string;
};

export function CalendarHeader<TMode extends string = CalendarMode>({
  compact = false,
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
  /** A phone-narrow calendar: one row, and the modes in a menu instead of buttons. */
  compact?: boolean;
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
          data-calendar-page="-1"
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
          data-calendar-page="1"
          className="fb-slide-right-1"
          onClick={() => navigate('next')}
          type="button"
        >
          ›
        </button>
      </div>
      <strong title={title}>{title}</strong>
      {compact && modes.length > 1 ? (
        <select
          aria-label={labels?.mode ?? 'Mode'}
          className="frog-calendar__mode-menu"
          onChange={(change) => setMode?.(change.currentTarget.value as TMode)}
          value={mode}
        >
          {modes.map((candidate) => (
            <option key={candidate} value={candidate}>
              {labels?.modes?.[candidate] ?? candidate}
            </option>
          ))}
        </select>
      ) : (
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
      )}
    </header>
  );
}

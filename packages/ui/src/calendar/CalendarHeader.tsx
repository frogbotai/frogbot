'use client';

import { format } from 'date-fns';
import type { ReactNode } from 'react';

import { type CalendarMode, parseCalendarDate } from './core/index.js';

type HeaderMode = CalendarMode | 'quarter';

const LABELS: Record<HeaderMode | 'fit', string> = {
  day: 'Day',
  fit: 'Fit to tasks',
  month: 'Month',
  quarter: 'Quarter',
  week: 'Week',
};

export function CalendarHeader<TMode extends HeaderMode = CalendarMode>({
  actions,
  date,
  label,
  mode,
  modeLabels,
  modes = ['month', 'week', 'day'] as TMode[],
  navigate,
  onFit,
  setMode,
  timeZone = 'UTC',
  todayOutside = false,
}: {
  /** After the mode buttons, such as the Unscheduled button. */
  actions?: ReactNode;
  date: string;
  /** Replaces the date label, for views that show a range. */
  label?: string;
  mode: TMode;
  /** Translated button labels. @default 'Day', 'Week', 'Month', 'Quarter' and 'Fit to tasks' */
  modeLabels?: Partial<Record<TMode | 'fit', string>>;
  modes?: TMode[];
  navigate: (direction: 'next' | 'previous' | 'today') => void;
  /** Shows a Fit button after the arrows, which fits the view to the work. */
  onFit?: () => void;
  setMode?: (mode: TMode) => void;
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
        {onFit ? (
          <button
            aria-label={modeLabels?.fit ?? LABELS.fit}
            className="fb-slide-up-1 frog-calendar__fit"
            onClick={onFit}
            title={modeLabels?.fit ?? LABELS.fit}
            type="button"
          >
            ⤢
          </button>
        ) : null}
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
            {modeLabels?.[candidate] ?? LABELS[candidate]}
          </button>
        ))}
        {actions}
      </div>
    </header>
  );
}

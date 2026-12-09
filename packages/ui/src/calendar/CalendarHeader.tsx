'use client';

import { format } from 'date-fns';
import type { ReactNode } from 'react';

import { type CalendarMode, parseCalendarDate } from './core/index.js';

/** The header's words, translated by the app; English when left out. */
export type CalendarHeaderLabels = {
  /** Names the phone header's mode menu. */
  mode?: string;
  next?: string;
  previous?: string;
  today?: string;
};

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
  compact = false,
  date,
  label,
  labels,
  mode,
  modeLabels,
  modes = ['month', 'week', 'day'] as TMode[],
  navigate,
  onFit,
  setMode,
  timeZone = 'UTC',
  todayShown = false,
  todayOutside = false,
}: {
  /** Controls after the mode switch, such as the Unscheduled button. */
  actions?: ReactNode;
  /** A phone-narrow calendar: one row, the modes in a menu instead of buttons, and no Fit (314 rule 2). */
  compact?: boolean;
  date: string;
  /** Replaces the date label, for views that show a range. */
  label?: string;
  labels?: CalendarHeaderLabels;
  mode: TMode;
  /** Translated button labels. @default 'Day', 'Week', 'Month', 'Quarter' and 'Fit to tasks' */
  modeLabels?: Partial<Record<TMode | 'fit', string>>;
  modes?: TMode[];
  navigate: (direction: 'next' | 'previous' | 'today') => void;
  /** Shows a Fit button after the arrows, which fits the view to the work; not on a compact header. */
  onFit?: () => void;
  setMode?: (mode: TMode) => void;
  timeZone?: string;
  /** Today is already on screen, so the Today button has nothing to do. */
  todayShown?: boolean;
  /** Marks Today with a dot when today isn't in view, so it's clear the button moves the view. */
  todayOutside?: boolean;
}) {
  const zoned = parseCalendarDate(date, timeZone);
  const title = label ?? format(zoned, mode === 'day' ? 'EEEE, MMMM d, yyyy' : 'MMMM yyyy');

  return (
    <header className={`frog-calendar__header${compact ? ' frog-calendar__header--compact' : ''}`}>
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
          className={`frog-calendar__today fb-slide-up-1${todayOutside ? ' frog-calendar__today--away' : ''}`}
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
        {onFit && !compact ? (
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
      <strong title={title}>{title}</strong>
      {compact && modes.length > 1 ? (
        <div className="frog-calendar__modes">
          <select
            aria-label={labels?.mode ?? 'Mode'}
            className="frog-calendar__mode-menu"
            onChange={(change) => setMode?.(change.currentTarget.value as TMode)}
            value={mode}
          >
            {modes.map((candidate) => (
              <option key={candidate} value={candidate}>
                {modeLabels?.[candidate] ?? LABELS[candidate]}
              </option>
            ))}
          </select>
          {actions}
        </div>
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
                  {modeLabels?.[candidate] ?? LABELS[candidate]}
                </button>
              ))
            : null}
          {actions}
        </div>
      )}
    </header>
  );
}

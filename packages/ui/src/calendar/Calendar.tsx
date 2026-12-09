'use client';

import type { ReactNode } from 'react';

import { CalendarHeader, type CalendarHeaderLabels } from './CalendarHeader.js';
import { type CalendarEvent, type CalendarMode, dayKey, getRangeDays } from './core/index.js';
import { calendarTitle } from './core/locale.js';
import { MonthGrid } from './MonthGrid.js';
import { TimeGrid, type TimeGridProps } from './TimeGrid.js';
import { useCalendar } from './useCalendar.js';
import { useNow } from './useNow.js';

export type CalendarProps<T extends CalendarEvent> = TimeGridProps<T> & {
  /** The header's Previous, Today and Next words, translated by the app. */
  labels?: CalendarHeaderLabels;
  /** Translated labels for the mode buttons. @default 'Day', 'Week' and 'Month' */
  modeLabels?: Partial<Record<CalendarMode, string>>;
  modes?: CalendarMode[];
  /** Over the grid, which stays usable around it, such as an empty-range pill. */
  overlay?: ReactNode;
  /** Between the header and the grid, such as a progress bar or an error banner. */
  status?: ReactNode;
};

export function Calendar<T extends CalendarEvent>(props: CalendarProps<T>) {
  const navigation = useCalendar(props);
  const now = useNow();
  const visibleDays = props.mode === 'month' ? 42 : props.mode === 'week' ? 7 : 1;
  const todayShown =
    now !== null &&
    getRangeDays(navigation.range, visibleDays).some(
      (day) => dayKey(day, navigation.range.timeZone) === dayKey(now, props.timeZone ?? 'UTC'),
    );

  return (
    <section
      aria-busy={props.loading || props.refreshing || undefined}
      className={`frog-calendar frog-calendar--${props.mode}`}
    >
      <CalendarHeader
        date={props.date}
        label={calendarTitle(props.mode, navigation.range, props.locale ?? 'en-US')}
        labels={props.labels}
        mode={props.mode}
        modeLabels={props.modeLabels}
        modes={props.modes}
        navigate={navigation.navigate}
        setMode={navigation.setMode}
        timeZone={props.timeZone}
        todayShown={todayShown}
      />
      {props.status}
      <div className="frog-calendar__body">
        {props.mode === 'month' ? <MonthGrid {...props} /> : <TimeGrid {...props} />}
        {props.overlay}
      </div>
    </section>
  );
}

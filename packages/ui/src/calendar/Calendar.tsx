'use client';

import type { ReactNode } from 'react';

import { CalendarHeader } from './CalendarHeader.js';
import type { CalendarEvent, CalendarMode } from './core/index.js';
import { MonthGrid } from './MonthGrid.js';
import { TimeGrid, type TimeGridProps } from './TimeGrid.js';
import { useCalendar } from './useCalendar.js';

export type CalendarProps<T extends CalendarEvent> = TimeGridProps<T> & {
  /** Translated labels for the mode buttons. @default 'Day', 'Week' and 'Month' */
  modeLabels?: Partial<Record<CalendarMode, string>>;
  modes?: CalendarMode[];
  /** Over the grid, which stays usable around it, such as an empty-range pill. */
  overlay?: ReactNode;
  /** Marks the calendar busy while newer events load; the events on screen stay as they are. */
  refreshing?: boolean;
  /** Between the header and the grid, such as a progress bar or an error banner. */
  status?: ReactNode;
};

export function Calendar<T extends CalendarEvent>(props: CalendarProps<T>) {
  const navigation = useCalendar(props);

  return (
    <section aria-busy={props.loading || props.refreshing || undefined} className="frog-calendar">
      <CalendarHeader
        date={props.date}
        mode={props.mode}
        modeLabels={props.modeLabels}
        modes={props.modes}
        navigate={navigation.navigate}
        setMode={navigation.setMode}
        timeZone={props.timeZone}
      />
      {props.status}
      <div className="frog-calendar__body">
        {props.mode === 'month' ? <MonthGrid {...props} /> : <TimeGrid {...props} />}
        {props.overlay}
      </div>
    </section>
  );
}

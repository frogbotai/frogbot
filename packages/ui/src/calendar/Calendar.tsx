'use client';

import type { ReactNode } from 'react';

import { CalendarHeader, type CalendarHeaderLabels } from './CalendarHeader.js';
import {
  type CalendarEvent,
  type CalendarMode,
  dayKey,
  getRangeDays,
  isCompactMonth,
  shownDays,
} from './core/index.js';
import { calendarTitle } from './core/locale.js';
import { MonthGrid } from './MonthGrid.js';
import { TimeGrid, type TimeGridProps } from './TimeGrid.js';
import { useCalendar } from './useCalendar.js';
import { useNow } from './useNow.js';
import { useWidth } from './useWidth.js';

/** Below this calendar width the header is one row with the modes in a menu (121 rule 6). */
export const PHONE_CALENDAR_PX = 560;

export type CalendarLabels = CalendarHeaderLabels & {
  /** The compact month's day list count, such as `11 tasks`; the bare number when left out. */
  count?: (count: number) => string;
  /** Week's button word when week draws 3 days. @default '3 days' */
  threeDays?: string;
};

export type CalendarProps<T extends CalendarEvent> = TimeGridProps<T> & {
  /** After the header's mode buttons, such as the Unscheduled button. */
  actions?: ReactNode;
  /** Beside the grid, which narrows for it, such as the Unscheduled tray. */
  aside?: ReactNode;
  /** The header's words, translated by the app. */
  labels?: CalendarLabels;
  /** Translated labels for the mode buttons. @default 'Day', 'Week' and 'Month' */
  modeLabels?: Partial<Record<CalendarMode, string>>;
  modes?: CalendarMode[];
  /** Over the grid, which stays usable around it, such as an empty-range pill. */
  overlay?: ReactNode;
  /** Between the header and the grid, such as a progress bar or an error banner. */
  status?: ReactNode;
  /**
   * The calendar's width in px, when the app measures it to fetch the shown days; the calendar
   * measures itself otherwise. Week draws 3 days below 720 px, month draws dots below 480 px.
   */
  width?: number;
};

export function Calendar<T extends CalendarEvent>(props: CalendarProps<T>) {
  const own = useWidth<HTMLElement>();
  const width = props.width ?? own.width;
  const days = shownDays(props.mode, width);
  const navigation = useCalendar({ ...props, days });
  const now = useNow();
  const todayShown =
    now !== null &&
    getRangeDays(navigation.range, days).some(
      (day) => dayKey(day, navigation.range.timeZone) === dayKey(now, props.timeZone ?? 'UTC'),
    );

  const phone = width !== undefined && width < PHONE_CALENDAR_PX;
  const grid = { ...props, days, width };

  return (
    <section
      aria-busy={props.loading || props.refreshing || undefined}
      className={[
        'frog-calendar',
        `frog-calendar--${props.mode}`,
        phone && 'frog-calendar--phone',
        isCompactMonth(width) && 'frog-calendar--narrow',
      ]
        .filter(Boolean)
        .join(' ')}
      ref={own.ref}
    >
      <CalendarHeader
        actions={props.actions}
        compact={phone}
        date={props.date}
        label={calendarTitle(props.mode, navigation.range, props.locale ?? 'en-US')}
        labels={props.labels}
        mode={props.mode}
        modeLabels={{
          ...props.modeLabels,
          ...(shownDays('week', width) === 3 ? { week: props.labels?.threeDays ?? '3 days' } : {}),
        }}
        modes={props.modes}
        navigate={navigation.navigate}
        setMode={navigation.setMode}
        timeZone={props.timeZone}
        todayShown={todayShown}
      />
      {props.status}
      <div className="frog-calendar__frame">
        <div className="frog-calendar__body">
          {props.mode === 'month' ? (
            <MonthGrid
              {...grid}
              compact={isCompactMonth(width)}
              countLabel={props.labels?.count}
              loading={
                isCompactMonth(width)
                  ? Boolean(props.loading || props.refreshing || props.overlay)
                  : props.loading
              }
            />
          ) : (
            <TimeGrid {...grid} />
          )}
          {props.overlay}
        </div>
        {props.aside}
      </div>
    </section>
  );
}

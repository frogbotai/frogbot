import { describe, expect, expectTypeOf, it } from 'vitest';

import type {
  TimelineItem,
  TimelineMode,
  TimelineProps,
  UseTimelineProps,
} from '../../../packages/ui/src/index.js';
import * as ui from '../../../packages/ui/src/index.js';

const isViewExport = (name: string) =>
  /board|calendar|timeline|^(EventChip|MonthGrid|TimeGrid|expandToCells|getVisibleRange|PHONE_CALENDAR_PX)$/i.test(
    name,
  ) && !/^Dashboard/.test(name);

describe('@frogbotai/ui view exports', () => {
  it('exports the board, calendar and timeline building blocks, and nothing else of theirs', () => {
    expect(Object.keys(ui).filter(isViewExport).sort()).toEqual(
      [
        'Board',
        'BoardCard',
        'BoardColumn',
        'Calendar',
        'CalendarHeader',
        'EventChip',
        'MonthGrid',
        'PHONE_CALENDAR_PX',
        'TimeGrid',
        'Timeline',
        'calendarTitle',
        'createCalendarDay',
        'createCalendarRange',
        'expandToCells',
        'getTimelineRange',
        'getVisibleRange',
        'isCalendarNoopDrop',
        'layoutTimelineBars',
        'moveCalendarEvent',
        'moveTimelineItem',
        'resizeCalendarEvent',
        'resizeTimelineItem',
        'useBoard',
        'useCalendar',
        'useTimeline',
      ].sort(),
    );
  });

  it('keeps layout constants and internal helpers private', () => {
    for (const name of ['TIMELINE_DAY_WIDTH', 'TIMELINE_MODES', 'getDayAt', 'stepTimelineDate']) {
      expect(ui).not.toHaveProperty(name);
    }
  });

  it('names zoom levels modes in the public types', () => {
    expectTypeOf<TimelineProps<TimelineItem>>()
      .toHaveProperty('mode')
      .toEqualTypeOf<TimelineMode>();
    expectTypeOf<TimelineProps<TimelineItem>>().toHaveProperty('modes');
    expectTypeOf<TimelineProps<TimelineItem>>().toHaveProperty('onSetMode');
    expectTypeOf<TimelineProps<TimelineItem>>().not.toHaveProperty('scale');
    expectTypeOf<TimelineProps<TimelineItem>>().not.toHaveProperty('scales');
    expectTypeOf<TimelineProps<TimelineItem>>().not.toHaveProperty('onSetScale');
    expectTypeOf<UseTimelineProps<TimelineItem>>().toHaveProperty('items');
    expectTypeOf(ui.getTimelineRange).parameter(0).toHaveProperty('mode');
  });
});

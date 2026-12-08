'use client';

import { TZDate } from '@date-fns/tz';
import { format } from 'date-fns';
import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useRef,
} from 'react';

import { CalendarHeader } from '../calendar/CalendarHeader.js';
import { Skeleton } from '../components/skeleton.js';
import CheckmarkCircleIcon from '../icons/icons/CheckmarkCircleIcon.js';
import {
  formatTimelineRange,
  getNowOffset,
  getTimelineRange,
  getWeekendDays,
  layoutTimelineBars,
  stepTimelineDate,
  TIMELINE_DAY_WIDTH,
  TIMELINE_MODES,
  type TimelineDateOnly,
  type TimelineEdge,
  type TimelineItem,
  type TimelineMode,
  type TimelineRange,
} from './core.js';
import { CurrentTimeIndicator, useNow } from './CurrentTimeIndicator.js';
import { BAR_GAP, minBarWidth } from './labels.js';
import { TimelineHoverCard, useBarHoverCard } from './TimelineHoverCard.js';
import { useTimeline, type UseTimelineProps } from './useTimeline.js';
import { type TimelineBarLayout, useTimelineLayout, useTrackMetrics } from './useTimelineLayout.js';

/** One horizontal band of the timeline: a group, or the whole timeline when there is no grouping. */
export type TimelineBand = {
  key: string;
  label?: ReactNode;
};

export type TimelineProps<T extends TimelineItem> = UseTimelineProps<T> & {
  /** Bands from top to bottom. Leave it out for one unlabeled band. */
  bands?: TimelineBand[];
  /** Extra class names for a bar, such as a done or selected state. */
  barClassName?: (item: T) => string | undefined;
  /** Whether a bar's record is the one open, for screen readers (`aria-current`). */
  isCurrent?: (item: T) => boolean;
  /** Whether bars can be resized. Turn it off when there is no end date to save. */
  canResize?: boolean;
  /** A date in the range to show, as an ISO string; the mode decides the range around it. */
  date: string;
  /** Which of the items' dates are date-only values, read on their UTC day. */
  dateOnly?: TimelineDateOnly;
  /** The band an item belongs to, by key. Items in no listed band are not shown. */
  getBand?: (item: T) => string;
  /**
   * A bar's title as text, measured to decide whether it fits inside the bar or goes beside it
   * with room kept in its row. Without it, titles stay inside and truncate.
   */
  getLabel?: (item: T) => string;
  /** Whether an item is done: a short chip shows a check instead of its title. */
  isDone?: (item: T) => boolean;
  /** Draws skeleton bars in every band while the first records load. */
  loading?: boolean;
  /** Called with the new date when the header's arrows or Today move the range. */
  onNavigate?: (date: string) => void;
  /** Called when a bar is clicked, or focused and Enter pressed, without a drag. */
  onOpen?: (item: T, event: MouseEvent | KeyboardEvent) => void;
  /** Called with the mode a header button picks. */
  onSetMode?: (mode: TimelineMode) => void;
  /** Stacks each band's bars in the order of `items`, such as a configured sort, not by start. */
  ordered?: boolean;
  /** Drawn at the right end inside a bar when the title leaves 64px or more, such as an assignee. */
  renderAside?: (item: T) => ReactNode;
  renderBar: (item: T) => ReactNode;
  /** The card shown on hover or keyboard focus, such as the full title, dates and fields. */
  renderHover?: (item: T) => ReactNode;
  /** Over the tracks, which stay usable around it, such as an empty-range card. */
  overlay?: ReactNode;
  /** Dims the bars on screen while newer ones load. */
  refreshing?: boolean;
  /** The zoom level shown. */
  mode: TimelineMode;
  /** Translated labels for the mode buttons. @default 'Day', 'Week', 'Month' */
  modeLabels?: Partial<Record<TimelineMode, string>>;
  /** The mode buttons, in order. @default ['day', 'week', 'month'] */
  modes?: TimelineMode[];
  /** Between the header and the tracks, such as a progress bar or an error banner. */
  status?: ReactNode;
  /** The first day of the week, 0 for Sunday: where ranges start and which days are the weekend. @default 0 */
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
};

const ROW_HEIGHT = 32;
const TRACK_PADDING = 6;
const WEEKEND_MIN_DAY = 6;
const SINGLE_BAND: TimelineBand[] = [{ key: '' }];

type Tick = { first: number; label: string; weekend: boolean };

/** Three skeleton bars for a band, at offsets and lengths (2 to 6 days) fixed by its key. */
export function getSkeletonBars(key: string, days: number): { first: number; length: number }[] {
  let seed = [...key].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7);
  const next = () => {
    seed = (seed * 1_103_515_245 + 12_345) >>> 0;

    return seed / 2 ** 32;
  };

  return [0, 1, 2].map((row) => {
    const length = Math.min(days, 2 + Math.floor(next() * 5));
    const first = Math.floor(((row + next()) / 3) * Math.max(1, days - length));

    return { first, length };
  });
}

function getTicks(range: TimelineRange, mode: TimelineMode, weekend: number[]): Tick[] {
  return range.days.flatMap((key, index) => {
    const day = new Date(`${key}T12:00:00Z`);
    const zoned = new TZDate(day.getTime(), 'UTC');
    const starts =
      mode === 'day' ||
      (mode === 'week' && index % 7 === 0) ||
      (mode === 'month' && key.endsWith('-01'));

    if (!starts) return [];

    const newMonth = index === 0 || key.endsWith('-01');
    const pattern =
      mode === 'month' ? 'MMMM yyyy' : mode === 'week' ? 'MMM d' : newMonth ? 'EEE MMM d' : 'EEE d';

    return [
      {
        first: index,
        label: format(zoned, pattern),
        weekend: mode === 'day' && weekend.includes(day.getUTCDay()),
      },
    ];
  });
}

const percent = (value: number, days: number) => `${(value / days) * 100}%`;

function weekendStripe(range: TimelineRange, weekend: [number, number]): CSSProperties {
  const firstWeekday = new Date(`${range.days[0]}T12:00:00Z`).getUTCDay();
  const offset = (weekend[0] - firstWeekday + 7) % 7;
  const [a, b, c] = offset === 6 ? [1, 6, 7] : [0, offset, offset + 2];

  return {
    '--frog-timeline-weekend-a': a,
    '--frog-timeline-weekend-b': b,
    '--frog-timeline-weekend-c': c,
  } as CSSProperties;
}

/**
 * Records as bars across time, in bands. A sideways drag moves a bar by whole days, its edges
 * change one date, and a click opens it. Short bars become solid chips with their title beside
 * them, in room kept free in their row. The band column and the mode stay pinned while the track
 * scrolls inside the timeline, and one line marks now.
 */
export function Timeline<T extends TimelineItem>({
  bands = SINGLE_BAND,
  barClassName,
  isCurrent,
  canEdit = () => true,
  canResize = true,
  date,
  dateOnly = {},
  getBand = () => bands[0]?.key ?? '',
  getLabel,
  isDone,
  items,
  loading = false,
  onMove,
  onNavigate,
  onOpen,
  onResize,
  onSetMode,
  ordered = false,
  overlay,
  refreshing = false,
  renderAside,
  renderBar,
  renderHover,
  mode,
  modeLabels,
  modes = TIMELINE_MODES,
  status,
  timeZone,
  weekStartsOn = 0,
}: TimelineProps<T>) {
  const timeline = useTimeline({ canEdit, dateOnly, items, onMove, onResize, timeZone });
  const tracks = useRef<HTMLDivElement | null>(null);
  const range = getTimelineRange({ date, mode, timeZone, weekStartsOn });
  const days = range.days.length;
  const now = useNow();
  const weekend = getWeekendDays(weekStartsOn);
  const ticks = getTicks(range, mode, weekend);
  const labelled = bands.some((band) => band.label !== undefined);
  const { dayWidth, font } = useTrackMetrics(tracks, days, mode);
  const nowOffset = getNowOffset({ days: range.days, mode: mode, now, timeZone });
  const layout = useTimelineLayout({
    bands,
    dateOnly,
    dayWidth,
    font,
    getBand,
    getLabel,
    hasAside: Boolean(renderAside),
    isDone,
    items: timeline.rest,
    mode: mode,
    ordered,
    range,
  });

  const card = useBarHoverCard({
    dragging: Boolean(timeline.drag),
    hasCard: Boolean(renderHover),
  });

  const hovered = card.hover
    ? timeline.items.find((item) => item.id === card.hover?.id)
    : undefined;

  const hoveredBar = hovered
    ? [...layout.values()].flatMap((band) => band.bars).find((bar) => bar.item.id === hovered.id)
    : undefined;

  const navigate = (direction: 'next' | 'previous' | 'today') => {
    if (direction === 'today') return onNavigate?.(new Date().toISOString());

    onNavigate?.(
      stepTimelineDate({ date, direction: direction === 'next' ? 1 : -1, mode, timeZone }),
    );
  };

  const press = (item: T, kind: 'move' | TimelineEdge) => (pointer: PointerEvent<HTMLElement>) => {
    if (kind !== 'move') pointer.stopPropagation();
    card.close();
    timeline.begin(item, kind, pointer, dayWidth);
  };

  const open = (item: T) => (event: MouseEvent | KeyboardEvent) => {
    if (timeline.wasDragged()) return;
    onOpen?.(item, event);
  };

  const preview = (bar: TimelineBarLayout<T>): TimelineBarLayout<T> => {
    if (timeline.drag?.id !== bar.item.id) return bar;

    const shown = timeline.items.find((item) => item.id === bar.item.id) ?? bar.item;
    const [moved] = layoutTimelineBars([shown], range, { dateOnly }).bars;

    return moved ? { ...bar, ...moved, row: bar.row } : { ...bar, item: shown };
  };

  const placement = (bar: TimelineBarLayout<T>): CSSProperties => {
    const length = bar.last - bar.first + 1;

    if (bar.marker && length === 1) {
      return { left: `calc(${percent(bar.first + 0.5, days)} - 4px)`, width: 8 };
    }

    return {
      left: percent(bar.first, days),
      minWidth: minBarWidth(mode, dayWidth, length),
      width: `calc(${percent(length, days)} - ${BAR_GAP}px)`,
    };
  };

  const renderTimelineBar = (laid: TimelineBarLayout<T>) => {
    const bar = preview(laid);
    const { item } = bar;
    const editable = canEdit(item);
    const done = isDone?.(item) ?? false;
    const edges: TimelineEdge[] =
      editable && canResize
        ? [
            ...(bar.clippedStart ? [] : (['start'] as const)),
            ...(bar.clippedEnd ? [] : (['end'] as const)),
          ]
        : [];

    const classes = [
      'frog-timeline__bar',
      editable ? 'frog-timeline__bar--editable' : '',
      timeline.drag?.id === item.id ? 'frog-timeline__bar--dragging' : '',
      bar.clippedStart ? 'frog-timeline__bar--clipped-start' : '',
      bar.clippedEnd ? 'frog-timeline__bar--clipped-end' : '',
      barClassName?.(item) ?? '',
    ];

    const hover = card.barProps(item.id);

    return (
      <div
        {...hover}
        aria-current={isCurrent?.(item) || undefined}
        className={classes.filter(Boolean).join(' ')}
        data-id={item.id}
        data-label-hidden={bar.outside && bar.labelRoom === 0 ? '' : undefined}
        data-label-outside={bar.outside ? 'end' : undefined}
        data-long={bar.long ? '' : undefined}
        data-marker={bar.marker ? '' : undefined}
        key={item.id}
        onClick={open(item)}
        onKeyDown={(keyboard) => {
          hover.onKeyDown(keyboard);
          if (keyboard.target !== keyboard.currentTarget) return;
          if (keyboard.key !== 'Enter' && keyboard.key !== ' ') return;
          keyboard.preventDefault();
          onOpen?.(item, keyboard);
        }}
        onPointerDown={press(item, 'move')}
        role="button"
        style={
          {
            '--frog-timeline-bar-color': item.color,
            '--frog-timeline-label-room': bar.outside ? `${bar.labelRoom}px` : undefined,
            ...placement(bar),
            top: TRACK_PADDING + bar.row * ROW_HEIGHT,
          } as CSSProperties
        }
        tabIndex={0}
      >
        {bar.outside && done && bar.width >= 18 && !bar.marker ? (
          <CheckmarkCircleIcon className="frog-timeline__chip-check" size={14} />
        ) : null}
        <div className="frog-timeline__bar-content">{renderBar(item)}</div>
        {bar.aside && renderAside ? (
          <div className="frog-timeline__bar-aside">{renderAside(item)}</div>
        ) : null}
        {edges.map((edge) => (
          <span
            aria-hidden="true"
            className={`frog-timeline__resize frog-timeline__resize--${edge}`}
            data-edge={edge}
            key={edge}
            onPointerDown={press(item, edge)}
          />
        ))}
      </div>
    );
  };

  const shaded = dayWidth >= WEEKEND_MIN_DAY;

  return (
    <section
      aria-busy={loading || refreshing || undefined}
      className={`frog-timeline${refreshing ? ' frog-timeline--refreshing' : ''}`}
    >
      <CalendarHeader
        date={date}
        label={formatTimelineRange(range)}
        mode={mode}
        modeLabels={modeLabels}
        modes={modes}
        navigate={navigate}
        setMode={onSetMode}
        timeZone={timeZone}
        todayOutside={nowOffset === undefined}
      />
      {status}
      <div className="frog-timeline__body">
        <div className="frog-timeline__scroll">
          <div
            className={`frog-timeline__grid${labelled ? '' : ' frog-timeline__grid--unlabeled'}${shaded ? ' frog-timeline__grid--weekends' : ''}`}
            ref={tracks}
            style={
              {
                '--frog-timeline-days': days,
                '--frog-timeline-day-width': `${TIMELINE_DAY_WIDTH[mode]}px`,
                ...weekendStripe(range, weekend),
              } as CSSProperties
            }
          >
            <div className="frog-timeline__corner" />
            <div className="frog-timeline__scale">
              {hoveredBar ? (
                <span
                  aria-hidden="true"
                  className="frog-timeline__scale-hover"
                  style={{
                    left: percent(hoveredBar.first, days),
                    width: percent(hoveredBar.last - hoveredBar.first + 1, days),
                  }}
                />
              ) : null}
              {ticks.map((tick) => (
                <span
                  className="frog-timeline__tick"
                  data-weekend={tick.weekend ? '' : undefined}
                  key={tick.first}
                  style={{ left: percent(tick.first, days) }}
                >
                  {tick.label}
                </span>
              ))}
              {nowOffset === undefined ? null : (
                <span
                  className="frog-timeline__now-pill"
                  style={{ left: percent(nowOffset, days) }}
                >
                  {mode === 'day'
                    ? 'Today'
                    : String(Number(range.days[Math.floor(nowOffset)].slice(8)))}
                </span>
              )}
            </div>
            {bands.map((band) => {
              const laid = layout.get(band.key) ?? { bars: [], rows: 0 };

              return (
                <Fragment key={band.key}>
                  <div className="frog-timeline__band-label">
                    <span className="frog-timeline__band-name">{band.label}</span>
                  </div>
                  <div
                    className="frog-timeline__track"
                    data-band={band.key}
                    style={{
                      height: Math.max(loading ? 3 : 1, laid.rows) * ROW_HEIGHT + TRACK_PADDING * 2,
                    }}
                  >
                    {ticks.map((tick) => (
                      <span
                        className="frog-timeline__line"
                        key={tick.first}
                        style={{ left: percent(tick.first, days) }}
                      />
                    ))}
                    {loading
                      ? getSkeletonBars(band.key, days).map(({ first, length }, row) => (
                          <Skeleton
                            className="frog-timeline__skeleton"
                            key={row}
                            style={{
                              left: percent(first, days),
                              top: TRACK_PADDING + row * ROW_HEIGHT,
                              width: `calc(${percent(length, days)} - ${BAR_GAP}px)`,
                            }}
                          />
                        ))
                      : laid.bars.map(renderTimelineBar)}
                  </div>
                </Fragment>
              );
            })}
            {nowOffset === undefined ? null : (
              <CurrentTimeIndicator
                bands={bands.length}
                column={mode === 'month' ? undefined : Math.floor(nowOffset)}
                days={days}
                offset={nowOffset}
              />
            )}
          </div>
        </div>
        {overlay}
        {hovered && card.hover && renderHover ? (
          <TimelineHoverCard anchor={card.hover.anchor} id={card.cardId} onClose={card.close}>
            {renderHover(hovered)}
          </TimelineHoverCard>
        ) : null}
      </div>
    </section>
  );
}

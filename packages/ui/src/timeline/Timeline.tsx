'use client';

import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
} from 'react';

import { CalendarHeader } from '../calendar/CalendarHeader.js';
import { Skeleton } from '../components/skeleton.js';
import CheckmarkCircleIcon from '../icons/icons/CheckmarkCircleIcon.js';
import { BAND_WIDTH, clampBandWidth } from './bandWidth.js';
import {
  centerTimelineDate,
  formatTimelineRange,
  getNowOffset,
  getRangeCenter,
  getTimelineRange,
  getWeekendDays,
  layoutTimelineBars,
  MODE_SPEC,
  stepTimelineDate,
  TIMELINE_MODES,
  type TimelineDateOnly,
  type TimelineEdge,
  type TimelineItem,
  type TimelineMode,
  type TimelineRange,
  todayKey,
} from './core.js';
import { CurrentTimeIndicator, useNow } from './CurrentTimeIndicator.js';
import { BAR_GAP, LABEL_GAP } from './labels.js';
import { getTicks } from './ticks.js';
import { TimelineBandLabel, TimelineBandResizer } from './TimelineBandLabel.js';
import { TimelineHoverCard, useBarHoverCard } from './TimelineHoverCard.js';
import { TimelineScale } from './TimelineScale.js';
import { useTimeline, type UseTimelineProps } from './useTimeline.js';
import {
  measureBar,
  type TimelineBarLayout,
  useTimelineLayout,
  useTrackMetrics,
} from './useTimelineLayout.js';
import { useTimelineViewport } from './useTimelineViewport.js';
import { isInWindow, type TimelineWindow, visibleWindow } from './window.js';

export { BAND_WIDTH, clampBandWidth } from './bandWidth.js';

/** One horizontal band of the timeline: a group, or the whole timeline when there is no grouping. */
export type TimelineBand = {
  key: string;
  label?: ReactNode;
  /** The band's name as text, for its collapse button. @default the label when it is text, else the key */
  name?: string;
};

export type TimelineProps<T extends TimelineItem> = UseTimelineProps<T> & {
  /** Bands from top to bottom. Leave it out for one unlabeled band. */
  bands?: TimelineBand[];
  /** The band column's width in px, 160 to 480. @default 200 */
  bandWidth?: number;
  /** Keys of the bands folded to a 32px strip of their bars' days. */
  collapsed?: string[];
  /** Extra class names for a bar, such as a done or selected state. */
  barClassName?: (item: T) => string | undefined;
  /** Whether a bar's record is the one open, for screen readers (`aria-current`). */
  isCurrent?: (item: T) => boolean;
  /** Whether bars can be resized. Turn it off when there is no end date to save. */
  canResize?: boolean;
  /** The first visible day, as a `yyyy-MM-dd` key or an ISO string; the mode decides how far the track runs. */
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
  /** The locale for the header's dates. @default 'en-US' */
  locale?: string;
  /** Called with the new first visible day when the header's arrows or Today move the range. */
  onNavigate?: (date: string) => void;
  /** Shows a Fit button beside Today, which should fit the zoom and range to the work. */
  onFit?: () => void;
  /**
   * Called with the band column's new width when a drag on its right edge ends, or with
   * `undefined` on a double-click, which resets it. Without it, the column can't be resized.
   */
  onBandWidth?: (width: number | undefined) => void;
  /** Called when a band's chevron is pressed. Without it, bands can't be folded. */
  onToggleBand?: (key: string, collapsed: boolean) => void;
  /** Called when a bar is clicked, or focused and Enter pressed, without a drag. */
  onOpen?: (item: T, event: MouseEvent | KeyboardEvent) => void;
  /** Called with the mode a header button picks, and the first visible day that keeps the middle day in view. */
  onSetMode?: (mode: TimelineMode, date: string) => void;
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
  /** Translated labels for the header's buttons. @default 'Day', 'Week', 'Month', 'Quarter', 'Fit to tasks' */
  modeLabels?: Partial<Record<TimelineMode | 'fit', string>>;
  /** The mode buttons, in order. @default ['day', 'week', 'month'] */
  modes?: TimelineMode[];
  /** Between the header and the tracks, such as a progress bar or an error banner. */
  status?: ReactNode;
  /** The first day of the week, 0 for Sunday: where week ranges start and which days are the weekend. @default 0 */
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
};

const ROW_HEIGHT = 32;
const TRACK_PADDING = 6;
const BAR_HEIGHT = 26;
const HEADER_HEIGHT = 44;
const COLLAPSED_HEIGHT = 32;

/** A band's height in px: a 32px strip when folded, else its rows with padding. */
export function bandHeight(rows: number, collapsed: boolean): number {
  return collapsed ? COLLAPSED_HEIGHT : Math.max(1, rows) * ROW_HEIGHT + TRACK_PADDING * 2;
}

const WEEKEND_MIN_DAY = 6;
const SINGLE_BAND: TimelineBand[] = [{ key: '' }];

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
 * scrolls inside the timeline, and one line marks now. Bands fold to a strip of their bars' days,
 * show their counts, and only the bars near the screen are drawn.
 */
export function Timeline<T extends TimelineItem>({
  bands = SINGLE_BAND,
  bandWidth,
  barClassName,
  collapsed = [],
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
  locale = 'en-US',
  onBandWidth,
  onFit,
  onMove,
  onNavigate,
  onOpen,
  onResize,
  onSetMode,
  onToggleBand,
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
  const root = useRef<HTMLElement | null>(null);
  const tracks = useRef<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const range = getTimelineRange({ date, mode, timeZone });
  const days = range.days.length;
  const now = useNow();
  const weekend = getWeekendDays(weekStartsOn);
  const ticks = getTicks(range, mode, { locale, weekStartsOn });
  const labelled = bands.some((band) => band.label !== undefined);
  const { dayWidth, font, measured } = useTrackMetrics(tracks, days, mode);
  const nowOffset = getNowOffset({ days: range.days, mode, now, timeZone });
  const width = clampBandWidth(bandWidth ?? BAND_WIDTH.default);

  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = 0;
  }, [date, mode]);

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

  const viewport = useTimelineViewport(scroller, labelled ? width : 0, card.close);

  const hovered = card.hover
    ? timeline.items.find((item) => item.id === card.hover?.id)
    : undefined;

  const hoveredBar = hovered
    ? [...layout.values()].flatMap((band) => band.bars).find((bar) => bar.item.id === hovered.id)
    : undefined;

  const navigate = (direction: 'next' | 'previous' | 'today') => {
    if (direction === 'today') {
      return onNavigate?.(centerTimelineDate(todayKey(timeZone), mode));
    }

    onNavigate?.(
      stepTimelineDate({ date, direction: direction === 'next' ? 1 : -1, mode, timeZone }),
    );
  };

  const press = (item: T, kind: 'move' | TimelineEdge) => (pointer: PointerEvent<HTMLElement>) => {
    if (kind !== 'move') pointer.stopPropagation();
    card.close();

    timeline.begin(
      item,
      kind,
      pointer,
      dayWidth,
      pointer.currentTarget.closest('.frog-timeline__bar'),
    );
  };

  const open = (item: T) => (event: MouseEvent | KeyboardEvent) => {
    if (timeline.wasDragged()) return;
    onOpen?.(item, event);
  };

  const preview = (bar: TimelineBarLayout<T>): TimelineBarLayout<T> => {
    if (timeline.drag?.id !== bar.item.id) return bar;

    const shown = timeline.items.find((item) => item.id === bar.item.id) ?? bar.item;
    const [moved] = layoutTimelineBars([shown], range, { dateOnly }).bars;

    if (!moved) return { ...bar, item: shown };

    return {
      ...bar,
      ...moved,
      ...measureBar(moved.last - moved.first + 1, moved.first, dayWidth, mode),
      row: bar.row,
    };
  };

  const renderTimelineBar = (laid: TimelineBarLayout<T>, band: number) => {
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
        key={item.id}
        {...hover}
        aria-current={isCurrent?.(item) || undefined}
        className={classes.filter(Boolean).join(' ')}
        data-id={item.id}
        data-label-hidden={bar.outside && bar.labelRoom === 0 ? '' : undefined}
        data-label-outside={bar.outside ? 'end' : undefined}
        data-long={bar.long ? '' : undefined}
        data-marker={bar.marker ? '' : undefined}
        data-record-id={item.id}
        data-record-order={band * 10000 + bar.first}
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
            '--frog-timeline-bar-x': bar.long ? `${bar.left}px` : undefined,
            top: TRACK_PADDING + bar.row * ROW_HEIGHT,
            transform: `translateX(${bar.left}px)`,
            width: bar.width,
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
  const area = visibleWindow(viewport);
  const reach = (bar: TimelineBarLayout<T>) =>
    bar.left + bar.width + (bar.outside && bar.labelRoom > 0 ? LABEL_GAP + bar.labelRoom : 0);

  const shownBars = (bars: TimelineBarLayout<T>[], top: number, view?: TimelineWindow) =>
    bars.filter((bar) => {
      if (timeline.drag?.id === bar.item.id || isCurrent?.(bar.item)) return true;
      const rowTop = top + TRACK_PADDING + bar.row * ROW_HEIGHT;

      return isInWindow(view, {
        bottom: rowTop + BAR_HEIGHT,
        left: bar.left,
        right: reach(bar),
        top: rowTop,
      });
    });

  let bandTop = HEADER_HEIGHT;

  return (
    <section
      aria-busy={loading || refreshing || undefined}
      className={`frog-timeline${refreshing ? ' frog-timeline--refreshing' : ''}`}
      ref={root}
      style={
        bandWidth === undefined
          ? undefined
          : ({ '--frog-timeline-band-width': `${width}px` } as CSSProperties)
      }
    >
      <CalendarHeader<TimelineMode>
        date={date}
        label={formatTimelineRange(range, locale)}
        mode={mode}
        modeLabels={modeLabels}
        modes={modes}
        navigate={navigate}
        onFit={onFit}
        setMode={
          onSetMode && ((next) => onSetMode(next, centerTimelineDate(getRangeCenter(range), next)))
        }
        timeZone={timeZone}
        todayOutside={nowOffset === undefined}
      />
      {status}
      <div className="frog-timeline__body">
        <div className="frog-timeline__scroll" ref={scroller}>
          <div
            className={`frog-timeline__grid${labelled ? '' : ' frog-timeline__grid--unlabeled'}${shaded ? ' frog-timeline__grid--weekends' : ''}${ticks.minor ? ' frog-timeline__grid--minor' : ''}`}
            ref={tracks}
            style={
              {
                '--frog-timeline-days': days,
                '--frog-timeline-day-width': `${MODE_SPEC[mode].minDayWidth}px`,
                '--frog-timeline-minor-offset': ticks.minor?.offset,
                '--frog-timeline-minor-period': ticks.minor?.period,
                ...weekendStripe(range, weekend),
              } as CSSProperties
            }
          >
            <div className="frog-timeline__corner" />
            <TimelineScale
              days={days}
              hovered={hoveredBar}
              now={
                nowOffset === undefined
                  ? undefined
                  : {
                      label:
                        mode === 'day'
                          ? 'Today'
                          : String(Number(range.days[Math.floor(nowOffset)].slice(8))),
                      offset: nowOffset,
                    }
              }
              ticks={ticks}
            />
            {bands.map((band, index) => {
              const laid = layout.get(band.key) ?? { bars: [], rows: 0 };
              const folded = labelled && collapsed.includes(band.key) && !loading;
              const height = loading ? bandHeight(3, false) : bandHeight(laid.rows, folded);
              const top = bandTop;
              const name = band.name ?? (typeof band.label === 'string' ? band.label : band.key);
              const doneCount = isDone
                ? laid.bars.filter((bar) => isDone(bar.item)).length
                : undefined;

              bandTop += height;

              const toggle = onToggleBand ? () => onToggleBand(band.key, !folded) : undefined;

              return (
                <Fragment key={band.key}>
                  <TimelineBandLabel
                    count={labelled && !loading ? laid.bars.length : undefined}
                    done={doneCount}
                    folded={folded}
                    label={band.label}
                    name={name}
                    onToggle={labelled ? toggle : undefined}
                    row={index + 2}
                  />
                  {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events -- the band's chevron button is the keyboard path */}
                  <div
                    className={`frog-timeline__track${folded ? ' frog-timeline__track--collapsed' : ''}`}
                    data-band={band.key}
                    onClick={folded && toggle ? toggle : undefined}
                    style={{ gridRow: index + 2, height }}
                  >
                    {ticks.lines.map((line) => (
                      <span
                        className="frog-timeline__line"
                        data-faint={line.faint ? '' : undefined}
                        key={line.first}
                        style={{ left: percent(line.first, days) }}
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
                      : !measured
                        ? null
                        : folded
                          ? laid.bars
                              .filter((bar) =>
                                isInWindow(area, {
                                  bottom: top + height,
                                  left: bar.left,
                                  right: bar.left + bar.width,
                                  top,
                                }),
                              )
                              .map((bar) => (
                                <span
                                  aria-hidden="true"
                                  className="frog-timeline__density"
                                  key={bar.item.id}
                                  style={
                                    {
                                      '--frog-timeline-bar-color': bar.item.color,
                                      transform: `translateX(${bar.left}px)`,
                                      width: bar.width,
                                    } as CSSProperties
                                  }
                                />
                              ))
                          : shownBars(laid.bars, top, area).map((bar) =>
                              renderTimelineBar(bar, index),
                            )}
                  </div>
                </Fragment>
              );
            })}
            {labelled && onBandWidth ? (
              <TimelineBandResizer
                bands={bands.length}
                onChange={onBandWidth}
                root={root}
                width={width}
              />
            ) : null}
            {nowOffset === undefined ? null : (
              <CurrentTimeIndicator
                bands={bands.length}
                column={mode === 'day' || mode === 'week' ? Math.floor(nowOffset) : undefined}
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

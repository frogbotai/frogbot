'use client';

import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';

import { CalendarHeader } from '../calendar/CalendarHeader.js';
import { Skeleton } from '../components/skeleton.js';
import CheckmarkCircleIcon from '../icons/icons/CheckmarkCircleIcon.js';
import { BAND_WIDTH, clampBandWidth } from './bandWidth.js';
import {
  centerTimelineDate,
  formatTimelineRange,
  getItemSpan,
  getNowOffset,
  getRangeCenter,
  getTimelineRange,
  getWeekendDays,
  layoutTimelineBars,
  MODE_SPEC,
  stepTimelineDate,
  TIMELINE_MODES,
  type TimelineEdge,
  type TimelineItem,
  type TimelineMode,
  todayKey,
} from './core.js';
import { CurrentTimeIndicator, useNow } from './CurrentTimeIndicator.js';
import { BAR_GAP } from './labels.js';
import { getTicks } from './ticks.js';
import { TimelineBandLabel, TimelineBandResizer } from './TimelineBandLabel.js';
import { TimelineBandGhosts } from './TimelineGhost.js';
import { TimelineHoverCard, useBarHoverCard } from './TimelineHoverCard.js';
import type { TimelineBand, TimelineProps } from './timelineProps.js';
import { TimelineScale } from './TimelineScale.js';
import {
  bandHeight,
  barParts,
  getSkeletonBars,
  HEADER_HEIGHT,
  percent,
  ROW_HEIGHT,
  TRACK_PADDING,
  weekendStripe,
} from './trackGeometry.js';
import { useTimeline } from './useTimeline.js';
import { useTimelineCreate } from './useTimelineCreate.js';
import { useTimelineDrop } from './useTimelineDrop.js';
import {
  measureBar,
  type TimelineBarLayout,
  useTimelineLayout,
  useTrackMetrics,
} from './useTimelineLayout.js';
import { useFillHeight, useTimelineViewport } from './useTimelineViewport.js';
import { isBarInWindow, isInWindow, visibleWindow } from './window.js';

export { BAND_WIDTH, clampBandWidth } from './bandWidth.js';
export type { TimelineBand, TimelineProps } from './timelineProps.js';
export { bandHeight, getSkeletonBars } from './trackGeometry.js';

const WEEKEND_MIN_DAY = 6;
const SINGLE_BAND: TimelineBand[] = [{ key: '' }];

/**
 * Records as bars across time, in bands. A sideways drag moves a bar by whole days, its edges
 * change one date, and a click opens it. Short bars become solid chips with their title beside
 * them, in room kept free in their row. The band column and the mode stay pinned while the track
 * scrolls inside the timeline, and one line marks now. Bands fold to a strip of their bars' days,
 * show their counts, and only the bars near the screen are drawn.
 */
export function Timeline<T extends TimelineItem>({
  actions,
  aside,
  bands = SINGLE_BAND,
  bandWidth,
  barClassName,
  collapsed = [],
  isCurrent,
  canEdit = () => true,
  canResize = true,
  compact = false,
  createPaused = false,
  date,
  dateOnly = {},
  dropping,
  getBand = () => bands[0]?.key ?? '',
  getLabel,
  isDone,
  items,
  loading = false,
  locale = 'en-US',
  onBandWidth,
  onCreate,
  onDropTarget,
  onFit,
  onMove,
  onNavigate,
  onOpen,
  onResize,
  onSetMode,
  onToggleBand,
  ordered = false,
  overlay,
  placeholder,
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
  const root = useRef<HTMLElement | null>(null);
  const tracks = useRef<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const timeline = useTimeline({ canEdit, dateOnly, items, onMove, onResize, scroller, timeZone });

  const range = getTimelineRange({ compact, date, mode, timeZone });
  const days = range.days.length;
  const now = useNow();
  const weekend = getWeekendDays(weekStartsOn);
  const ticks = getTicks(range, mode, { locale, weekStartsOn });
  const labelled = bands.some((band) => band.label !== undefined);
  const { dayWidth, font, measured } = useTrackMetrics(tracks, days, mode);
  const nowOffset = getNowOffset({ days: range.days, mode, now, timeZone });
  const width = clampBandWidth(bandWidth ?? BAND_WIDTH.default);

  const shownMode = useRef(mode);
  const [todayPresses, setTodayPresses] = useState(0);

  useEffect(() => {
    const node = scroller.current;
    const today = centerTimelineDate(todayKey(timeZone), mode, compact);
    const middle = compact && (mode !== shownMode.current || date === today);

    shownMode.current = mode;
    if (node) node.scrollLeft = middle ? (node.scrollWidth - node.clientWidth) / 2 : 0;
  }, [compact, date, mode, timeZone, todayPresses]);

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

  useFillHeight(scroller);
  const create = useTimelineCreate({
    busy: Boolean(timeline.drag || dropping) || createPaused,
    dateOnly,
    dayWidth,
    mode,
    onCreate,
    range,
    scroller,
  });

  const drop = useTimelineDrop({ dateOnly, dropping, mode, onDropTarget, range, tracks });

  const viewport = useTimelineViewport(scroller, labelled ? width : 0, card.close);

  const hovered = card.hover
    ? timeline.items.find((item) => item.id === card.hover?.id)
    : undefined;

  const findBar = (id: string | undefined) =>
    id === undefined
      ? undefined
      : [...layout.values()].flatMap((band) => band.bars).find((bar) => bar.item.id === id);

  const hoveredBar = findBar(hovered?.id);

  const navigate = (direction: 'next' | 'previous' | 'today') => {
    const today = centerTimelineDate(todayKey(timeZone), mode, compact);

    if (direction === 'today' && compact && date === today) setTodayPresses((count) => count + 1);
    if (direction === 'today') return onNavigate?.(today);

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
    const { classes, edges } = barParts({
      bar,
      dragging: timeline.drag?.id === item.id,
      editable,
      extra: barClassName?.(item),
      resizable: canResize,
    });

    const hover = card.barProps(item.id);

    return (
      <div
        key={item.id}
        {...hover}
        aria-current={isCurrent?.(item) || undefined}
        className={classes}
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
  const draggedBar = findBar(timeline.drag?.id);

  const dragged = draggedBar && timeline.drag?.days ? preview(draggedBar) : undefined;

  const placed = placeholder
    ? layoutTimelineBars([{ id: '', ...placeholder.range }], range, { dateOnly }).bars[0]
    : undefined;

  const drawn = create.draft?.drawing ? create.draft : drop;
  const marked = dragged ?? drawn ?? hoveredBar;

  const area = visibleWindow(viewport);
  const shownBars = (bars: TimelineBarLayout<T>[], top: number) =>
    bars.filter(
      (bar) =>
        timeline.drag?.id === bar.item.id || isCurrent?.(bar.item) || isBarInWindow(area, bar, top),
    );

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
        compact={compact}
        date={date}
        label={formatTimelineRange(range, locale, compact)}
        mode={mode}
        modeLabels={modeLabels}
        modes={modes}
        navigate={navigate}
        onFit={onFit}
        setMode={
          onSetMode &&
          ((next) => onSetMode(next, centerTimelineDate(getRangeCenter(range), next, compact)))
        }
        timeZone={timeZone}
        actions={actions}
        todayOutside={nowOffset === undefined}
      />
      {status}
      <div className="frog-timeline__frame">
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
                  '--frog-timeline-view-width': viewport.width ? `${viewport.width}px` : undefined,
                  ...weekendStripe(range, weekend),
                } as CSSProperties
              }
            >
              <div className="frog-timeline__corner" />
              <TimelineScale
                days={days}
                active={Boolean(dragged ?? drawn)}
                hovered={marked}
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
                      row={index * 2 + 2}
                    />
                    {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events -- the band's chevron button is the keyboard path */}
                    <div
                      className={`frog-timeline__track${folded ? ' frog-timeline__track--collapsed' : ''}${onCreate && !loading ? ' frog-timeline__track--create' : ''}`}
                      data-band={band.key}
                      onClick={folded && toggle && !onCreate ? toggle : undefined}
                      onPointerDown={
                        loading
                          ? undefined
                          : (pointer) =>
                              create.press(band.key, pointer, folded ? toggle : undefined)
                      }
                      onPointerLeave={create.leave}
                      onPointerMove={folded || loading ? undefined : create.hover(band.key)}
                      style={
                        {
                          '--frog-timeline-band-row': index * 2 + 2,
                          '--frog-timeline-track-row': index * 2 + 3,
                          height,
                        } as CSSProperties
                      }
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
                            : shownBars(laid.bars, top).map((bar) => renderTimelineBar(bar, index))}
                      {measured && !folded && !loading ? (
                        <TimelineBandGhosts
                          band={band.key}
                          dayWidth={dayWidth}
                          drag={
                            draggedBar && dragged && getBand(draggedBar.item) === band.key
                              ? {
                                  dates: getItemSpan(dragged.item, range, dateOnly) ?? dragged,
                                  from: draggedBar,
                                  kind: timeline.drag?.kind ?? 'move',
                                  to: dragged,
                                }
                              : undefined
                          }
                          draft={create.draft ?? (drop ? { ...drop, drawing: true } : null)}
                          locale={locale}
                          placeholder={
                            placed && placeholder?.band === band.key
                              ? { row: create.placeholderRow(), span: placed }
                              : undefined
                          }
                          range={range}
                        />
                      ) : null}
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
                  rows={bands.length * 2}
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
        {aside}
      </div>
    </section>
  );
}

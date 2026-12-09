'use client';

import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  layoutTimelineBars,
  MODE_SPEC,
  type TimelineBar,
  type TimelineDateOnly,
  type TimelineItem,
  type TimelineMode,
  type TimelineRange,
} from './core.js';
import {
  BAR_GAP,
  BAR_INSET,
  DONE_ICON_WIDTH,
  footprintPx,
  isLabelOutside,
  LABEL_GAP,
  LABEL_PAD,
  labelWidth,
  MARKER_WIDTH,
  measureTitle,
  minBarWidth,
} from './labels.js';

const ASIDE_MIN = 64;

const LONG_BAR = 100;

/** A laid-out bar with where it's drawn and where its title goes, in px. */
export type TimelineBarLayout<T extends TimelineItem> = TimelineBar<T> & {
  /** Room inside the bar after the title for the first field. */
  aside: boolean;
  /** How wide the label beside the bar is drawn; 0 hides it. */
  labelRoom: number;
  left: number;
  /** Wide enough that the title sticks to the visible edge while scrolling. */
  long: boolean;
  /** A one-day item on a day narrower than 8px, drawn as a marker. */
  marker: boolean;
  /** The title moves out of the bar, which becomes a solid chip. */
  outside: boolean;
  width: number;
};

export type TimelineBandLayout<T extends TimelineItem> = {
  bars: TimelineBarLayout<T>[];
  rows: number;
};

/** The track's measured day width and the font bar titles are drawn in. */
export function useTrackMetrics(
  grid: RefObject<HTMLElement | null>,
  days: number,
  mode: TimelineMode,
) {
  const [metrics, setMetrics] = useState({ font: '', width: 0 });

  useLayoutEffect(() => {
    const element = grid.current;

    if (!element) return;

    const measure = () => {
      const track = element.querySelector('.frog-timeline__track');
      const width = track ? track.getBoundingClientRect().width : 0;
      const font = `500 12px ${getComputedStyle(element).fontFamily || 'sans-serif'}`;

      setMetrics((current) =>
        current.width === width && current.font === font ? current : { font, width },
      );
    };

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(element);

    return () => observer.disconnect();
  }, [grid, days, mode]);

  const dayWidth = metrics.width > 0 ? metrics.width / days : MODE_SPEC[mode].minDayWidth;

  return { dayWidth, font: metrics.font || '500 12px sans-serif', measured: metrics.width > 0 };
}

type LayoutInput<T extends TimelineItem> = {
  bands: { key: string }[];
  dateOnly: TimelineDateOnly;
  dayWidth: number;
  font: string;
  getBand: (item: T) => string;
  getLabel?: (item: T) => string;
  hasAside: boolean;
  isDone?: (item: T) => boolean;
  items: T[];
  mode: TimelineMode;
  ordered: boolean;
  range: TimelineRange;
};

/** A bar's left edge and width in track px, or a centred marker for a one-day item on a narrow day. */
export function measureBar(days: number, first: number, dayWidth: number, mode: TimelineMode) {
  const marker = days === 1 && dayWidth < MARKER_WIDTH;

  if (marker) {
    return { left: (first + 0.5) * dayWidth - MARKER_WIDTH / 2, marker, width: MARKER_WIDTH };
  }

  return {
    left: first * dayWidth + BAR_GAP / 2,
    marker,
    width: Math.max(minBarWidth(mode, dayWidth, days), days * dayWidth - BAR_GAP),
  };
}

/** Lays out every band's bars and labels, in px, at the track's day width. */
export function layoutTimelineBands<T extends TimelineItem>({
  bands,
  dateOnly,
  dayWidth,
  font,
  getBand,
  getLabel,
  hasAside,
  isDone,
  items,
  mode,
  ordered,
  range,
}: LayoutInput<T>): Map<string, TimelineBandLayout<T>> {
  const trackWidth = dayWidth * range.days.length;
  const sizes = new Map<string, { content: number; title: number }>();
  const sizeOf = (item: T) => {
    let size = sizes.get(item.id);

    if (!size) {
      const title = getLabel ? measureTitle(getLabel(item), font) : 0;

      size = { content: title + (title && isDone?.(item) ? DONE_ICON_WIDTH : 0), title };
      sizes.set(item.id, size);
    }

    return size;
  };

  const reserve = (item: T, days: number) => {
    const { width } = measureBar(days, 0, dayWidth, mode);
    const room = getLabel ? footprintPx(width, sizeOf(item).content) : width + BAR_GAP;

    return Math.ceil(room / dayWidth);
  };

  return new Map(
    bands.map((band) => {
      const layout = layoutTimelineBars(
        items.filter((item) => getBand(item) === band.key),
        range,
        { dateOnly, ordered, reserve },
      );

      const placed = layout.bars.map((bar) => {
        const { content, title } = sizeOf(bar.item);
        const geometry = measureBar(bar.last - bar.first + 1, bar.first, dayWidth, mode);
        const outside = Boolean(getLabel) && isLabelOutside(geometry.width, content);

        return {
          ...bar,
          ...geometry,
          aside: hasAside && !outside && geometry.width - BAR_INSET - content >= ASIDE_MIN,
          labelRoom: 0,
          long: !outside && geometry.width > LONG_BAR,
          outside,
          title,
        };
      });

      const bars = placed.map(({ title, ...bar }) => {
        if (!bar.outside) return bar;

        const right = bar.left + bar.width;
        const next = placed
          .filter((other) => other.row === bar.row && other.left >= right)
          .reduce((nearest, other) => Math.min(nearest, other.left), trackWidth + LABEL_PAD);

        return {
          ...bar,
          labelRoom: labelWidth(
            title,
            next - right - LABEL_GAP - LABEL_PAD,
            trackWidth - right - LABEL_GAP - LABEL_PAD,
          ),
        };
      });

      return [band.key, { bars, rows: layout.rows }];
    }),
  );
}

/**
 * The bands' layout, worked out once per items, range, day width and font, never on a render that
 * only moves a drag preview.
 */
export function useTimelineLayout<T extends TimelineItem>(input: LayoutInput<T>) {
  const latest = useRef(input);

  latest.current = input;

  const { dateOnly, dayWidth, font, hasAside, items, mode, ordered, range } = input;
  const bandKeys = input.bands.map((band) => band.key).join('\u0000');

  return useMemo(
    () => layoutTimelineBands(latest.current),
    [
      items,
      range.start,
      range.days.length,
      dayWidth,
      font,
      mode,
      ordered,
      dateOnly.start,
      dateOnly.end,
      bandKeys,
      hasAside,
    ],
  );
}

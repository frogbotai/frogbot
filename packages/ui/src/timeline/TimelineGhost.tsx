'use client';

import type { CSSProperties, ReactNode } from 'react';

import { shiftKey } from '../calendar/core/index.js';
import PlusSignIcon from '../icons/icons/PlusSignIcon.js';
import { type TimelineEdge, type TimelineRange, type TimelineSpan } from './core.js';
import { formatDayKey, formatSpan } from './create.js';
import { BAR_GAP } from './labels.js';
import { ROW_HEIGHT, TRACK_PADDING } from './trackGeometry.js';
import type { TimelineCreateDraft } from './useTimelineCreate.js';

/**
 * An outline of days on a track: `hover` is the faint length a click would create, with a plus at
 * its start; `draw` is a range being dragged out; `placeholder` holds a create's place while its
 * form is open; `origin` marks where a dragged bar started.
 */
export function TimelineGhost({
  dayWidth,
  kind,
  row = 0,
  span,
}: {
  dayWidth: number;
  kind: 'draw' | 'hover' | 'origin' | 'placeholder';
  /** The row the outline sits in, from the top of the track. */
  row?: number;
  span: TimelineSpan;
}) {
  return (
    <div
      aria-hidden="true"
      className="frog-timeline__ghost"
      data-kind={kind}
      style={{
        top: TRACK_PADDING + row * ROW_HEIGHT,
        transform: `translateX(${span.first * dayWidth}px)`,
        width: (span.last - span.first + 1) * dayWidth - BAR_GAP,
      }}
    >
      {kind === 'hover' ? <PlusSignIcon aria-hidden size={14} /> : null}
    </div>
  );
}

/**
 * The dates a drag would save, in a small dark chip above the bar's row, centred on its days. It
 * only changes when the snapped day does.
 */
export function TimelineDragChip({
  children,
  dayWidth,
  row,
  span,
}: {
  children: ReactNode;
  dayWidth: number;
  row: number;
  span: TimelineSpan;
}) {
  return (
    <div
      className="frog-timeline__drag-chip"
      role="status"
      style={
        {
          '--frog-timeline-chip-x': `${((span.first + span.last + 1) / 2) * dayWidth}px`,
          top: TRACK_PADDING + row * ROW_HEIGHT - 8,
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}

/** A drag's chip text: the new range for a move, or the moved edge's day and the length for a resize. */
export function dragLabel(
  span: TimelineSpan,
  kind: 'move' | TimelineEdge,
  range: TimelineRange,
  locale?: string,
): ReactNode {
  if (kind === 'move') return formatSpan(span, range, locale);
  const edge = shiftKey(range.days[0], kind === 'start' ? span.first : span.last);
  const length = span.last - span.first + 1;

  return (
    <>
      <strong>{formatDayKey(edge, locale)}</strong>
      {`\u00a0·\u00a0${length}\u00a0${length === 1 ? 'day' : 'days'}`}
    </>
  );
}

/**
 * A band's outlines and chips: a dragged bar's start and its new dates, the create under the
 * pointer or being drawn with its dates, and a create's placeholder while its form is open.
 */
export function TimelineBandGhosts({
  band,
  dayWidth,
  drag,
  draft,
  locale,
  placeholder,
  range,
}: {
  band: string;
  dayWidth: number;
  /**
   * A bar of this band being dragged: where it started, how, the visible days it would land on, and
   * all of its new days, which can run past the range.
   */
  drag?: {
    dates: TimelineSpan;
    from: TimelineSpan & { row: number };
    kind: 'move' | TimelineEdge;
    to: TimelineSpan;
  };
  draft: TimelineCreateDraft | null;
  locale?: string;
  placeholder?: { row: number; span: TimelineSpan };
  range: TimelineRange;
}) {
  const days = range.days.length;
  const own = draft?.band === band ? draft : undefined;
  const shown = (span: TimelineSpan) => ({
    first: span.first,
    last: Math.min(days - 1, span.last),
  });

  return (
    <>
      {drag ? (
        <>
          <TimelineGhost dayWidth={dayWidth} kind="origin" row={drag.from.row} span={drag.from} />
          <TimelineDragChip dayWidth={dayWidth} row={drag.from.row} span={drag.to}>
            {dragLabel(drag.dates, drag.kind, range, locale)}
          </TimelineDragChip>
        </>
      ) : null}
      {own ? (
        <TimelineGhost
          dayWidth={dayWidth}
          kind={own.drawing ? 'draw' : 'hover'}
          row={own.row}
          span={shown(own)}
        />
      ) : null}
      {own?.drawing ? (
        <TimelineDragChip dayWidth={dayWidth} row={own.row} span={own}>
          {formatSpan(own, range, locale)}
        </TimelineDragChip>
      ) : null}
      {placeholder && !own?.drawing ? (
        <TimelineGhost
          dayWidth={dayWidth}
          kind="placeholder"
          row={placeholder.row}
          span={shown(placeholder.span)}
        />
      ) : null}
    </>
  );
}

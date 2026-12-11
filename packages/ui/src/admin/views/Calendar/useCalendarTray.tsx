'use client';

import type { Column } from 'payload';
import { type ReactNode, useEffect, useState } from 'react';

import { type CalendarDrop, locateCalendarDrop } from '../../../calendar/locateDrop.js';
import type { CalendarCreate } from '../../../calendar/useCalendar.js';
import { FieldCell } from '../../fields/FieldCell/index.client.js';
import { getPath } from '../cells.js';
import { type SavedDoc } from '../records/saveRecord.js';
import { useScheduleTray } from '../unscheduled/useScheduleTray.js';
import type { Row } from './CalendarEvent.client.js';

const isEmptyValue = (value: unknown) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);

/**
 * The calendar's Unscheduled tray (116) on the shared tray. A row dropped on a week or day time
 * slot starts at the snapped time under the pointer for `defaultDuration` minutes; on an all-day or
 * month cell it takes that day. While a row is dragged, the slot shows a dashed placeholder with
 * the record's title and a day cell shows the placing outline.
 */
export function useCalendarTray({
  apply,
  canUpdate,
  collectionSlug,
  dateOnly,
  defaultDuration,
  end,
  endDateOnly,
  field,
  filter,
  formatDate,
  normalizeRow,
  searchIndex,
  setRows,
  snap,
  start,
  timeZone,
  titleOf,
}: {
  apply: (doc: SavedDoc) => void;
  /** The person can change the dates and `start` isn't required; off, there's no tray. */
  canUpdate: boolean;
  collectionSlug: string;
  dateOnly?: boolean;
  defaultDuration: number;
  end?: string;
  endDateOnly?: boolean;
  /** The first card field, shown at the end of each row (116). */
  field?: Pick<Column, 'accessor' | 'field'>;
  filter?: Record<string, unknown>;
  formatDate: (value: string) => string;
  normalizeRow: (doc: Record<string, unknown>) => Row;
  searchIndex?: string;
  setRows: (update: (rows: Row[]) => Row[]) => void;
  snap: number;
  start: string;
  timeZone: string;
  titleOf: (row: Row) => string;
}): {
  actions: ReactNode;
  aside: ReactNode;
  pill: ReactNode;
  /** The time slot a dragged row would take, with its title, for the grid's placeholder. */
  preview?: { label: string; range: CalendarCreate };
} {
  const locate = (point: { x: number; y: number }): CalendarDrop | undefined =>
    locateCalendarDrop(point, { dateOnly, defaultDuration, endDateOnly, snap, timeZone });

  const tray = useScheduleTray<Row>({
    apply,
    canUpdate,
    collectionSlug,
    end,
    filter,
    formatDate,
    locate: (point) => {
      const spot = locate(point);

      return spot ? { range: { end: spot.end, start: spot.start } } : undefined;
    },
    normalizeRow,
    renderAside: field
      ? (row) =>
          isEmptyValue(getPath(row, field.accessor)) ? null : (
            <FieldCell
              cellData={getPath(row, field.accessor)}
              collectionSlug={collectionSlug}
              field={field.field}
              link={false}
              rowData={row}
              viewType="calendar"
            />
          )
      : undefined,
    searchIndex,
    setRows,
    start,
    titleOf,
    view: `calendar:${collectionSlug}`,
  });

  const [preview, setPreview] = useState<{ label: string; range: CalendarCreate }>();
  const dragging = tray.dragging;

  useEffect(() => {
    if (!dragging) {
      setPreview(undefined);

      return;
    }

    const spot = locate(dragging);

    spot?.cell?.setAttribute('data-drop', '');

    setPreview(
      spot && !spot.cell
        ? { label: dragging.title, range: { end: spot.end, start: spot.start } }
        : undefined,
    );

    return () => spot?.cell?.removeAttribute('data-drop');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- locate reads only props that stay put during a drag
  }, [dragging]);

  return { actions: tray.actions, aside: tray.aside, pill: tray.pill, preview };
}

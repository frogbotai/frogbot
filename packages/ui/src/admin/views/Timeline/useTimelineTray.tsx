'use client';

import { type ClientField } from 'payload';
import { type ReactNode, useRef } from 'react';

import type { TimelineBand } from '../../../timeline/Timeline.js';
import type { TimelineDropTarget } from '../../../timeline/useTimelineDrop.js';
import { getPath, setPath } from '../cells.js';
import { type SavedDoc } from '../records/saveRecord.js';
import { useScheduleTray } from '../unscheduled/useScheduleTray.js';
import { BarField } from './BarHoverCard.js';
import type { TimelineRow } from './TimelineView.client.js';

const isEmptyValue = (value: unknown) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);

/**
 * The timeline's Unscheduled tray (308) on the shared tray: a drag from a row onto a band saves the
 * mode's create length from the day under the pointer and, for a band of another group, that
 * group ("No value" clears it), which Undo puts back. The tray opens itself once per person and view when the range has
 * no dated records but undated ones match.
 */
export function useTimelineTray({
  apply,
  bandData,
  bands,
  canGroup,
  canUpdate,
  collectionSlug,
  end,
  field,
  filter,
  formatDate,
  getBand,
  groupBy,
  groupMany,
  normalizeRow,
  nothingDated,
  remember,
  searchIndex,
  setRows,
  sort,
  start,
  titleOf,
  unscheduledShown,
}: {
  apply: (doc: SavedDoc) => void;
  bandData: (band: string) => Record<string, unknown>;
  bands?: TimelineBand[];
  canGroup: boolean;
  /** The person can change the dates and `start` isn't required; off, there's no tray. */
  canUpdate: boolean;
  collectionSlug: string;
  end?: string;
  /** The first card field, shown at the end of each row. */
  field?: { accessor: string; field: ClientField };
  filter?: Record<string, unknown>;
  formatDate: (value: string) => string;
  getBand: (row: TimelineRow) => string;
  groupBy?: string;
  groupMany?: boolean;
  normalizeRow: (doc: Record<string, unknown>) => TimelineRow;
  nothingDated: boolean;
  remember: (patch: Record<string, unknown>) => void;
  searchIndex?: string;
  setRows: (update: (rows: TimelineRow[]) => TimelineRow[]) => void;
  sort?: string;
  start: string;
  titleOf: (row: TimelineRow) => string;
  unscheduledShown: boolean;
}): {
  actions: ReactNode;
  aside: ReactNode;
  dropping?: { x: number; y: number };
  onDropTarget: (target: TimelineDropTarget | undefined) => void;
  pill: ReactNode;
} {
  const dropTarget = useRef<TimelineDropTarget>(undefined);

  const tray = useScheduleTray<TimelineRow>({
    apply,
    autoOpen: {
      nothingDated,
      remember: () => remember({ unscheduledShown: true }),
      shown: unscheduledShown,
    },
    canUpdate,
    collectionSlug,
    end,
    filter,
    formatDate,
    groupOf: groupBy ? getBand : undefined,
    groups: groupBy ? bands : undefined,
    locate: (_drag, item) => {
      const target = dropTarget.current;

      if (!target) return undefined;
      const after =
        !canGroup || !groupBy || target.band === getBand(item)
          ? {}
          : target.band === ''
            ? setPath(groupBy, groupMany ? [] : null)
            : bandData(target.band);

      if (!groupBy || !Object.keys(after).length) return { range: target.range };

      return {
        also: {
          after,
          before: setPath(groupBy, getPath(item, groupBy) ?? null),
        },
        range: target.range,
      };
    },
    normalizeRow,
    renderAside: field
      ? (row) =>
          isEmptyValue(getPath(row, field.accessor)) ? null : (
            <BarField
              collectionSlug={collectionSlug}
              field={field.field}
              row={row}
              size={18}
              value={getPath(row, field.accessor)}
            />
          )
      : undefined,
    searchIndex,
    setRows,
    sort,
    start,
    titleOf,
    view: `timeline:${collectionSlug}`,
  });

  return {
    actions: tray.actions,
    aside: tray.aside,
    dropping: tray.dragging ? { x: tray.dragging.x, y: tray.dragging.y } : undefined,
    onDropTarget: (target) => {
      dropTarget.current = target;
    },
    pill: tray.pill,
  };
}

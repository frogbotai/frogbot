'use client';

import { useTranslation } from '@payloadcms/ui';
import type { Column } from 'payload';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { getPath, mergePaths, setPath } from '../cells.js';
import { type Translate } from '../notify.js';
import {
  toggleRecord,
  useRecordPanel,
  useRecordPanelEvents,
} from '../panel/RecordPanelProvider.client.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { type SavedDoc, useSaveRecord } from '../records/saveRecord.js';
import { BarField } from '../Timeline/BarHoverCard.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { TrayDragPill, UnscheduledButton, UnscheduledTray } from './UnscheduledTray.js';
import { type TrayDrag, useTrayDrag } from './useTrayDrag.js';
import { useUnscheduled } from './useUnscheduled.js';

const isEmptyValue = (value: unknown) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);

/** Where a tray row dropped: the dates it gets, and any other fields the spot sets. */
export type ScheduleTarget = {
  /** Extra values the spot sets and Undo puts back, such as a timeline band's group. */
  also?: { after: Record<string, unknown>; before: Record<string, unknown> };
  range: { end: string; start: string };
};

export type ScheduleRow = { end?: string; id: string; start?: string };

/**
 * The Unscheduled tray a calendar or timeline shares (116, 308): the header button, the tray
 * beside the grid, the pill that follows a dragged row, and the save when it drops. `locate` turns
 * the pointer and the dragged record into a spot, or nothing off the grid. The drop shows at once, saves through the save
 * queue and offers Undo, which clears the dates (and whatever `also` set) so the record returns to
 * the tray. A record dated or deleted in the record panel leaves the tray. With `autoOpen`, the tray opens itself once per person and view when nothing in range
 * has a date but undated records match.
 */
export function useScheduleTray<T extends ScheduleRow & Record<string, unknown>>({
  apply,
  autoOpen,
  canUpdate,
  collectionSlug,
  end,
  field,
  filter,
  formatDate,
  groupOf,
  groups,
  locate,
  normalizeRow,
  searchIndex,
  setRows,
  sort,
  start,
  titleOf,
  view,
}: {
  apply: (doc: SavedDoc) => void;
  autoOpen?: { nothingDated: boolean; remember: () => void; shown: boolean };
  /** The person can change the dates and `start` isn't required; off, there's no tray. */
  canUpdate: boolean;
  collectionSlug: string;
  end?: string;
  /** The first card field, drawn at the end of each row as a timeline bar draws it (116, 308). */
  field?: Pick<Column, 'accessor' | 'field'>;
  filter?: Record<string, unknown>;
  formatDate: (value: string) => string;
  groupOf?: (row: T) => string;
  groups?: { key: string; label?: ReactNode; name?: string }[];
  locate: (drag: TrayDrag, item: T) => ScheduleTarget | undefined;
  normalizeRow: (doc: Record<string, unknown>) => T;
  searchIndex?: string;
  setRows: (update: (rows: T[]) => T[]) => void;
  sort?: string;
  start: string;
  titleOf: (row: T) => string;
  /** The undo toast's view, such as `timeline:tasks`. */
  view: string;
}): {
  actions: ReactNode;
  aside: ReactNode;
  /** The pointer while a row is dragged. */
  dragging?: TrayDrag;
  pill: ReactNode;
  /** Reloads the count and rows, such as after a save elsewhere. */
  refresh: () => void;
} {
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const panel = useRecordPanel();
  const saveRecord = useSaveRecord();
  const labels = useRecordLabels();
  const undo = useUndoableChange();
  const tray = useUnscheduled({
    collectionSlug,
    enabled: canUpdate,
    end,
    filter,
    normalize: normalizeRow,
    searchIndex,
    sort,
    start,
  });

  const [open, setOpen] = useState(false);
  const [autoOpened, setAutoOpened] = useState(autoOpen?.shown ?? true);
  const rememberRef = useRef(autoOpen?.remember);
  rememberRef.current = autoOpen?.remember;
  const nothingDated = autoOpen?.nothingDated ?? false;

  useEffect(() => {
    if (autoOpened || !nothingDated || !tray.count) return;
    setAutoOpened(true);
    setOpen(true);
    rememberRef.current?.();
  }, [autoOpened, nothingDated, tray.count]);

  useRecordPanelEvents((event) => {
    if (event.type === 'deleted') return tray.remove(String(event.id));
    if (event.type !== 'saved') return;
    const dated =
      !isEmptyValue(getPath(event.doc, start)) || (end && !isEmptyValue(getPath(event.doc, end)));

    if (dated) tray.remove(String(event.doc.id));
    else tray.refresh();
  });

  const describe = (row: T) =>
    row.start && row.end && row.end.slice(0, 10) !== row.start.slice(0, 10)
      ? `${formatDate(row.start)} – ${formatDate(row.end)}`
      : formatDate(row.start ?? row.end ?? '');

  const unschedule = (doc: { id: number | string }) => {
    setRows((current) => current.filter((row) => row.id !== String(doc.id)));
    tray.refresh();
  };

  const schedule = async (item: T, target: ScheduleTarget): Promise<void> => {
    const patch = mergePaths(
      setPath(start, target.range.start),
      ...(end ? [setPath(end, target.range.end)] : []),
      target.also?.after ?? {},
    );

    const before = mergePaths(
      setPath(start, null),
      ...(end ? [setPath(end, null)] : []),
      target.also?.before ?? {},
    );

    tray.remove(item.id);

    setRows((current) => [
      ...current.filter((row) => row.id !== item.id),
      normalizeRow(mergePaths(item, patch)),
    ]);

    const doc = await saveRecord({
      collectionSlug,
      depth: 1,
      id: item.id,
      patch,
      retry: () => void schedule(item, target).catch(() => undefined),
    }).catch((error: unknown) => {
      unschedule(item);
      throw error;
    });

    apply(doc);

    undo.offer({
      changes: [
        undo.record({
          before,
          collectionSlug,
          id: item.id,
          onReverted: unschedule,
          save: { depth: 1 },
          since: typeof doc.updatedAt === 'string' ? doc.updatedAt : undefined,
        }),
      ],
      kind: 'scheduled',
      label: (count) =>
        count > 1
          ? t('frogbot:toastScheduledMany', { count, objects: labels(collectionSlug).plural })
          : t('frogbot:toastScheduled', {
              target: describe(normalizeRow(doc)),
              title: titleOf(item),
            }),
      view,
    });
  };

  const drag = useTrayDrag({
    onDrop: (dropped) => {
      const item = tray.rows.find((row) => row.id === dropped.id);
      const target = item && locate(dropped, item);

      if (item && target) void schedule(item, target).catch(() => undefined);
    },
  });

  return {
    actions: (
      <UnscheduledButton
        count={tray.count}
        onToggle={() => setOpen((current) => !current)}
        open={open}
      />
    ),
    aside: open ? (
      <UnscheduledTray
        collapsed={Boolean(drag.drag)}
        groupOf={groupOf}
        groups={groups}
        hasMore={tray.hasMore}
        loading={tray.loading}
        onClose={() => setOpen(false)}
        onLoadMore={tray.loadMore}
        onOpen={(row, event) => {
          if (drag.clicked()) return;

          toggleRecord(
            panel,
            row.id,
            event.nativeEvent instanceof MouseEvent ? event.nativeEvent : undefined,
          );
        }}
        onPress={(row, pointer) => drag.press(row.id, titleOf(row), pointer)}
        renderAside={
          field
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
            : undefined
        }
        rows={tray.rows}
        title="Unscheduled"
        titleOf={titleOf}
      />
    ) : undefined,
    dragging: drag.drag,
    pill: drag.drag ? <TrayDragPill drag={drag.drag} /> : null,
    refresh: tray.refresh,
  };
}

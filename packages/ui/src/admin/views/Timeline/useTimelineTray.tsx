'use client';

import { useTranslation } from '@payloadcms/ui';
import { type ClientField } from 'payload';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import type { TimelineBand } from '../../../timeline/Timeline.js';
import type { TimelineDropTarget } from '../../../timeline/useTimelineDrop.js';
import { getPath, mergePaths, setPath } from '../cells.js';
import { type Translate } from '../notify.js';
import {
  toggleRecord,
  useRecordPanel,
  useRecordPanelEvents,
} from '../panel/RecordPanelProvider.client.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { type SavedDoc, useSaveRecord } from '../records/saveRecord.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import {
  TrayDragPill,
  UnscheduledButton,
  UnscheduledTray,
} from '../unscheduled/UnscheduledTray.js';
import { useTrayDrag } from '../unscheduled/useTrayDrag.js';
import { useUnscheduled } from '../unscheduled/useUnscheduled.js';
import { BarField } from './BarHoverCard.js';

const isEmptyValue = (value: unknown) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);

import type { TimelineRow } from './TimelineView.client.js';

/**
 * The timeline's Unscheduled tray (308): the header button, the tray beside the tracks, and a
 * drag from a row onto a band, which saves the mode's create length from the day under the
 * pointer and, for a band of another group, that group ("No value" clears it). The drop offers Undo, which clears the
 * dates and puts the group back, so the record returns to the tray. The tray opens itself once per
 * person and view when the range has no dated records but undated ones match.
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
  const [autoOpened, setAutoOpened] = useState(unscheduledShown);
  const [dropping, setDropping] = useState<{ x: number; y: number }>();
  const dropTarget = useRef<TimelineDropTarget>(undefined);
  const rememberRef = useRef(remember);
  rememberRef.current = remember;

  useEffect(() => {
    if (autoOpened || !nothingDated || !tray.count) return;
    setAutoOpened(true);
    setOpen(true);
    rememberRef.current({ unscheduledShown: true });
  }, [autoOpened, nothingDated, tray.count]);

  useRecordPanelEvents((event) => {
    if (event.type === 'closed') return;
    if (event.type === 'deleted') return tray.remove(String(event.id));
    const dated =
      !isEmptyValue(getPath(event.doc, start)) || (end && !isEmptyValue(getPath(event.doc, end)));

    if (dated) tray.remove(String(event.doc.id));
    else tray.refresh();
  });

  const groupData = (band: string) => {
    if (!groupBy) return {};

    return band === '' ? setPath(groupBy, groupMany ? [] : null) : bandData(band);
  };

  const describe = (row: TimelineRow) =>
    row.start && row.end && row.end.slice(0, 10) !== row.start.slice(0, 10)
      ? `${formatDate(row.start)} – ${formatDate(row.end)}`
      : formatDate(row.start ?? row.end ?? '');

  const unschedule = (doc: { id: number | string }) => {
    setRows((current) => current.filter((row) => row.id !== String(doc.id)));
    tray.refresh();
  };

  const schedule = async (item: TimelineRow, target: TimelineDropTarget): Promise<void> => {
    const group = canGroup && target.band !== getBand(item) ? groupData(target.band) : {};
    const regroup = Object.keys(group).length > 0;
    const patch = mergePaths(
      setPath(start, target.range.start),
      ...(end ? [setPath(end, target.range.end)] : []),
      group,
    );

    const before = mergePaths(
      setPath(start, null),
      ...(end ? [setPath(end, null)] : []),
      regroup && groupBy ? setPath(groupBy, getPath(item, groupBy) ?? null) : {},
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
      view: `timeline:${collectionSlug}`,
    });
  };

  const drag = useTrayDrag({
    onDrop: (dropped) => {
      const item = tray.rows.find((row) => row.id === dropped.id);
      const target = dropTarget.current;

      setDropping(undefined);
      if (item && target) void schedule(item, target).catch(() => undefined);
    },
    onMove: (moved) => setDropping(moved ? { x: moved.x, y: moved.y } : undefined),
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
        groupOf={groupBy ? getBand : undefined}
        groups={groupBy ? bands : undefined}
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
    dropping,
    onDropTarget: (target) => {
      dropTarget.current = target;
    },
    pill: drag.drag ? <TrayDragPill drag={drag.drag} /> : null,
  };
}

'use client';

import {
  RelationshipProvider,
  useConfig,
  usePathname,
  useRouter,
  useSearchParams,
  useServerFunctions,
  useTableColumns,
  useTranslation,
} from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';
import type { OptionColor } from 'frogbot';
import { type ComponentType, useEffect, useMemo, useState } from 'react';

import type { WeekDay } from '../../../calendar/core/locale.js';
import { useBrowserTimeZone } from '../../../calendar/useBrowserTimeZone.js';
import { OptionPill } from '../../../components/option-pill.js';
import {
  formatTimelineRange,
  getTimelineRange,
  stepTimelineDate,
  type TimelineDateOnly,
  type TimelineMode,
  todayKey,
} from '../../../timeline/core.js';
import { createTimelineRange, type TimelineCreateRange } from '../../../timeline/create.js';
import { fitRange } from '../../../timeline/fit.js';
import { Timeline, type TimelineBand } from '../../../timeline/Timeline.js';
import { pickOptionColor } from '../../fields/optionColor.js';
import { getModeLabels, getRangeWhere, resolveEventColor } from '../Calendar/data.js';
import { getDatePath, getPath, mergePaths, setPath, toCellData } from '../cells.js';
import { getGroupValueKey } from '../groups/keys.js';
import type { ResolvedGroup } from '../groups/resolve.js';
import { type Translate } from '../notify.js';
import {
  toggleRecord,
  useRecordPanel,
  useRecordPanelEvents,
} from '../panel/RecordPanelProvider.client.js';
import { getViewCardColumns, getViewPreferenceKey, patchPreference } from '../preferences.js';
import { findRecords } from '../records/findRecords.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { type SavedDoc, useSaveRecord } from '../records/saveRecord.js';
import { getUseAsDone, isRecordDone, recordClassName } from '../records/state.js';
import { type RecordRange, useRangeRecords } from '../records/useRangeRecords.js';
import { useRevealRecord } from '../records/useRevealRecord.js';
import { useViewStates } from '../states/useViewStates.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { getBandControlsKey, useProvideBandControls } from './bandControls.js';
import { toggleBand } from './bands.js';
import { BarField, BarHoverCard, formatBarDates, TimelineBarBody } from './BarHoverCard.js';
import { getUpcomingQuery, toFitItem } from './fit.js';
import { useTimelineOpening } from './useTimelineOpening.js';
import { useTimelineTray } from './useTimelineTray.js';

/** A record as the timeline holds it: the document plus its bar's dates and color. */
export type TimelineRow = Record<string, unknown> & {
  color?: string;
  end?: string;
  id: string;
  start?: string;
};

const LIMIT = 1000;
const DAY = 86_400_000;

export function TimelineViewClient({
  Bar,
  bandWidth: initialBandWidth,
  canCreate,
  canGroup,
  canUpdate,
  collapsed: initialCollapsed,
  collectionSlug,
  color,
  date: openDate,
  dateFitted,
  dateOnly,
  end,
  filter,
  groupBy,
  groupMany,
  groups,
  noValueLabel,
  optionColors,
  mode: chosenMode,
  modes,
  searchIndex,
  sort,
  start,
  startRequired,
  unscheduledShown,
  viewSlug,
  weekStartsOn,
}: {
  Bar?: ComponentType<{ row: TimelineRow }>;
  /** The band column width the user last chose, in px. */
  bandWidth?: number;
  /** Whether the user can create records, which turns on click-and-drag create on the tracks. */
  canCreate: boolean;
  /** Whether the user can change the group field, so a drop from the tray into a band sets it. */
  canGroup: boolean;
  canUpdate: boolean;
  /** Band keys folded for this user: their own choice, else the view's `collapsed`. */
  collapsed: string[];
  collectionSlug: string;
  color?: string;
  date: string;
  /** The server fitted `date` to the work for `mode`, as no URL or last visit named one. */
  dateFitted?: boolean;
  dateOnly: TimelineDateOnly;
  end?: string;
  filter?: Record<string, unknown>;
  groupBy?: string;
  /** The group field holds a list, so a new record's band value is saved as a one-item list. */
  groupMany?: boolean;
  groups?: ResolvedGroup[];
  noValueLabel: string;
  optionColors?: Record<string, OptionColor>;
  mode: TimelineMode;
  modes: TimelineMode[];
  /** The collection's lexical search index, ORed into search as ranked matches. */
  searchIndex?: string;
  /** The view's `defaultSort`, which also orders the bars within each band. */
  sort?: string;
  start: string;
  /** The start field is required, so no record can be undated and there's no Unscheduled tray. */
  startRequired: boolean;
  /** Whether the tray already opened itself once for this user and view. */
  unscheduledShown: boolean;
  viewSlug: string;
  weekStartsOn: WeekDay;
}) {
  const { config, getEntityConfig } = useConfig();
  const { i18n } = useTranslation();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { date, mode, phone } = useTimelineOpening({ chosenMode, dateFitted, modes, openDate });

  const collectionConfig = getEntityConfig({ collectionSlug });
  const useAsDone = getUseAsDone(collectionConfig);
  const panel = useRecordPanel();
  const saveRecord = useSaveRecord();
  const labels = useRecordLabels();
  const undo = useUndoableChange();
  const t = i18n.t as Translate;
  const timeZone = useBrowserTimeZone();
  const { serverFunction } = useServerFunctions();
  const savedBands = JSON.stringify([initialCollapsed, initialBandWidth ?? null]);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [bandWidth, setBandWidth] = useState(initialBandWidth);
  const [pending, setPending] = useState<{ band: string; range: TimelineCreateRange }>();
  const creating = panel.state.mode === 'create';

  useEffect(() => {
    if (!creating) setPending(undefined);
  }, [creating]);

  useEffect(() => {
    const [saved, width] = JSON.parse(savedBands) as [string[], null | number];

    setCollapsed(saved);
    setBandWidth(width ?? undefined);
  }, [savedBands]);

  const remember = (patch: Record<string, unknown>) =>
    void patchPreference({
      key: getViewPreferenceKey(collectionSlug, viewSlug),
      patch,
      serverFunction,
    });

  const fold = (next: string[]) => {
    setCollapsed(next);
    remember({ collapsed: next });
  };

  const { columns: columnState } = useTableColumns();
  const useAsTitle = collectionConfig?.admin?.useAsTitle;
  const fields = useMemo(
    () => getViewCardColumns(columnState, useAsTitle),
    [columnState, useAsTitle],
  );

  const barColor = (value: unknown) =>
    pickOptionColor(optionColors, Array.isArray(value) ? value[0] : value) === 'gray'
      ? undefined
      : resolveEventColor({ optionColors, value });

  const normalizeRow = (row: Record<string, unknown>): TimelineRow => ({
    ...row,
    color: color ? barColor(getPath(row, color)) : undefined,
    end: getDatePath(row, end),
    id: String(row.id),
    start: getDatePath(row, start),
  });

  const toRange = (value: string, zone: string): RecordRange => {
    const visible = getTimelineRange({ compact: phone, date: value, mode, timeZone: zone });

    return {
      end: new Date(Date.parse(visible.end) + DAY).toISOString(),
      key: `${mode}:${visible.days.length}:${visible.start}`,
      start: new Date(Date.parse(visible.start) - DAY).toISOString(),
      visible: { end: visible.end, start: visible.start },
    };
  };

  const records = useRangeRecords({
    collectionSlug,
    filter,
    limit: LIMIT,
    neighbours: timeZone
      ? ([-1, 1] as const).map((direction) =>
          toRange(stepTimelineDate({ date, direction, mode, timeZone }), timeZone),
        )
      : [],
    normalize: normalizeRow,
    range: timeZone ? toRange(date, timeZone) : undefined,
    rangeWhere: (range) => getRangeWhere({ end, endOnly: true, range, start }),
    searchIndex,
    sort,
    start,
  });

  const { setRows } = records;
  const titleOf = (row: TimelineRow) =>
    formatDocTitle({ collectionConfig, data: row, dateFormat: config.admin.dateFormat, i18n });

  const dates = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeZone: timeZone ?? undefined,
  });

  const formatDate = (value: string) => dates.format(new Date(value));
  const rows = records.data?.rows ?? [];
  const shown = timeZone ? getTimelineRange({ compact: phone, date, mode, timeZone }) : undefined;
  const middle = Math.floor((shown?.days.length ?? 0) / 2);
  const centre = shown && createTimelineRange({ first: middle, last: middle }, shown, dateOnly);
  const states = useViewStates({
    collectionConfig,
    isEmpty: records.isEmpty,
    next: records.data?.next
      ? { date: records.data.next, go: () => navigate('date', records.data?.next ?? date) }
      : undefined,
    onCreate: canCreate && centre ? () => createAt(centre, '') : undefined,
    rangeLabel: shown ? `in ${formatTimelineRange(shown, i18n.language)}` : undefined,
    ranged: records.data?.hasAny,
    records,
    timeZone: timeZone ?? undefined,
    variant: 'pill',
  });

  useRevealRecord({
    collectionSlug,
    dates: [start, end],
    loaded: records.data !== undefined,
    navigate: (value) => navigate('date', value),
    rows,
  });

  useRecordPanelEvents((event) => {
    if (event.type === 'closed') return;

    if (event.type === 'deleted') {
      setRows((current) => current.filter((item) => item.id !== String(event.id)));

      return;
    }

    const saved = normalizeRow(event.doc);

    setRows((current) =>
      current.some((item) => item.id === saved.id)
        ? current.map((item) => (item.id === saved.id ? saved : item))
        : [...current, saved],
    );
  });

  const getBand = (row: TimelineRow) => {
    if (!groupBy) return '';
    const value = getPath(row, groupBy);

    return getGroupValueKey(Array.isArray(value) ? value[0] : value);
  };

  const getBands = (): TimelineBand[] | undefined => {
    if (!groupBy) return undefined;
    const listed: TimelineBand[] = (groups ?? []).map((group) => ({
      key: group.key,
      label: group.color ? <OptionPill color={group.color}>{group.label}</OptionPill> : group.label,
      name: group.label,
    }));

    const known = new Set(listed.map((band) => band.key));
    const extra: TimelineBand[] = [];

    for (const row of rows) {
      const key = getBand(row);
      if (known.has(key)) continue;
      known.add(key);
      const value = toCellData(getPath(row, groupBy));

      const name = key === '' ? noValueLabel : String(value);

      extra.push({ key, label: name, name });
    }

    return [
      ...listed,
      ...extra.filter(({ key }) => key !== ''),
      ...extra.filter(({ key }) => key === ''),
    ];
  };

  const bands = getBands();

  const bandData = (band: string) => {
    const value = groups?.find((group) => group.key === band)?.value;

    if (!groupBy || value === undefined || value === null) return {};

    return setPath(groupBy, groupMany ? [value] : value);
  };

  const createAt = (range: TimelineCreateRange, band: string) => {
    setPending({ band, range });

    panel.create(
      mergePaths(
        setPath(start, range.start),
        ...(end ? [setPath(end, range.end)] : []),
        bandData(band),
      ),
    );
  };

  useProvideBandControls(
    getBandControlsKey(collectionSlug, viewSlug),
    bands?.length
      ? {
          collapseAll: () => fold([...new Set([...collapsed, ...bands.map((band) => band.key)])]),
          expandAll: () => fold([]),
        }
      : undefined,
  );

  const navigate = (key: 'date' | 'mode', value: string, more: Record<string, string> = {}) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set(key, value);

    for (const [name, item] of Object.entries(more)) params.set(name, item);

    void router.replace(`${pathname}?${params}`);
  };

  const fit = async () => {
    if (!timeZone) return;
    const today = todayKey(timeZone);
    const upcoming = !rows.length;
    const items = upcoming
      ? await findRecords<{ docs: Record<string, unknown>[] }>({
          api: config.routes.api,
          collectionSlug,
          query: getUpcomingQuery({ end, filter, start, today }),
        })
          .then(({ docs }) => docs.map((doc) => toFitItem(doc, start, end)))
          .catch(() => [])
      : rows;

    const next = fitRange({ dateOnly, items, modes, timeZone, today, upcoming });

    navigate('mode', next.mode, { date: next.date });
  };

  const apply = (doc: SavedDoc) => {
    const saved = normalizeRow(doc);

    setRows((current) => current.map((row) => (row.id === saved.id ? { ...row, ...saved } : row)));
  };

  const save =
    (kind: 'moved' | 'resized') =>
    async (change: { end?: string; item: TimelineRow; start?: string }): Promise<void> => {
      const { item } = change;
      const before = mergePaths(
        ...(change.start === undefined ? [] : [setPath(start, getPath(item, start) ?? null)]),
        ...(end && change.end !== undefined ? [setPath(end, getPath(item, end) ?? null)] : []),
      );

      const doc = await saveRecord({
        collectionSlug,
        depth: 1,
        id: item.id,
        patch: mergePaths(
          ...(change.start === undefined ? [] : [setPath(start, change.start)]),
          ...(end && change.end !== undefined ? [setPath(end, change.end)] : []),
        ),
        retry: () => void save(kind)(change).catch(() => undefined),
      });

      apply(doc);

      const moved = normalizeRow(doc);
      const target =
        moved.start && moved.end && moved.end !== moved.start
          ? `${formatDate(moved.start)} – ${formatDate(moved.end)}`
          : formatDate(moved.start ?? moved.end ?? '');

      undo.offer({
        changes: [
          undo.record({
            before,
            collectionSlug,
            id: item.id,
            onReverted: apply,
            save: { depth: 1 },
            since: typeof doc.updatedAt === 'string' ? doc.updatedAt : undefined,
          }),
        ],
        kind,
        label: (count) =>
          count > 1
            ? t(kind === 'moved' ? 'frogbot:toastMovedMany' : 'frogbot:toastResizedMany', {
                count,
                objects: labels(collectionSlug).plural,
              })
            : t(kind === 'moved' ? 'frogbot:toastMoved' : 'frogbot:toastResized', {
                target,
                title: titleOf(item),
              }),
        view: `timeline:${collectionSlug}`,
      });
    };

  const tray = useTimelineTray({
    apply,
    bandData,
    bands,
    canGroup,
    canUpdate: canUpdate && !startRequired,
    collectionSlug,
    end,
    field: fields[0],
    filter,
    formatDate,
    getBand,
    groupBy,
    groupMany,
    normalizeRow,
    nothingDated: records.status === 'ready' && !rows.length,
    remember,
    searchIndex,
    setRows,
    sort,
    start,
    titleOf,
    unscheduledShown,
  });

  return (
    <RelationshipProvider>
      <div className="collection-timeline">
        {records.data?.truncated ? (
          <div className="collection-calendar__notice">
            {records.data.total && records.data.total > LIMIT
              ? `Showing the first ${LIMIT} of ${records.data.total.toLocaleString(i18n.language)} in this range. Zoom in or add a filter.`
              : `Showing the first ${LIMIT} in this range. Zoom in or add a filter.`}
          </div>
        ) : null}
        {timeZone ? (
          <Timeline
            actions={tray.actions}
            aside={tray.aside}
            bandWidth={bandWidth}
            bands={bands}
            collapsed={collapsed}
            compact={phone}
            barClassName={(row) =>
              recordClassName({
                done: isRecordDone(row, useAsDone),
                selected: panel.openId === row.id,
              })
            }
            canEdit={() => canUpdate}
            isCurrent={(row) => panel.openId === row.id}
            canResize={Boolean(end)}
            date={date}
            dateOnly={dateOnly}
            dropping={tray.dropping}
            getBand={getBand}
            getLabel={titleOf}
            isDone={useAsDone ? (row) => isRecordDone(row, useAsDone) : undefined}
            items={rows}
            loading={states.loading}
            locale={i18n.language}
            createPaused={panel.state.mode !== 'closed'}
            onCreate={canCreate ? createAt : undefined}
            onDropTarget={tray.onDropTarget}
            onFit={() => void fit()}
            onBandWidth={(width) => {
              setBandWidth(width);
              remember({ bandWidth: width });
            }}
            onMove={save('moved')}
            onNavigate={(value) => navigate('date', value)}
            onOpen={(row, event) =>
              toggleRecord(
                panel,
                row.id,
                event.nativeEvent instanceof MouseEvent ? event.nativeEvent : undefined,
              )
            }
            onResize={save('resized')}
            onSetMode={(value, from) => navigate('mode', value, { date: from })}
            onToggleBand={(key, next) => fold(toggleBand(collapsed, key, next))}
            ordered={Boolean(sort)}
            overlay={states.overlay}
            placeholder={creating ? pending : undefined}
            refreshing={states.refreshing}
            renderAside={
              fields[0]
                ? (row) => (
                    <BarField
                      collectionSlug={collectionSlug}
                      field={fields[0].field}
                      row={row}
                      size={18}
                      value={getPath(row, fields[0].accessor)}
                    />
                  )
                : undefined
            }
            renderHover={(row) => (
              <BarHoverCard
                collectionSlug={collectionSlug}
                columns={fields}
                dates={formatBarDates({ dateOnly, locale: i18n.language, row, timeZone })}
                done={isRecordDone(row, useAsDone)}
                hint={canUpdate ? 'Click to open · Drag to move' : 'Click to open'}
                row={row}
                title={titleOf(row)}
              />
            )}
            renderBar={(row) =>
              Bar ? (
                <Bar row={row} />
              ) : (
                <TimelineBarBody done={isRecordDone(row, useAsDone)} title={titleOf(row)} />
              )
            }
            mode={mode}
            modeLabels={getModeLabels(t)}
            modes={modes}
            status={states.status}
            timeZone={timeZone}
            weekStartsOn={weekStartsOn}
          />
        ) : null}
        {tray.pill}
      </div>
    </RelationshipProvider>
  );
}

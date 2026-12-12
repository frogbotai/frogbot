'use client';

import {
  useConfig,
  usePathname,
  useRouter,
  useSearchParams,
  useTableColumns,
  useTranslation,
} from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';
import type { CalendarMode, OptionColor } from 'frogbot';
import type { ComponentType } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Calendar } from '../../../calendar/Calendar.js';
import { DEFAULT_DURATION, DEFAULT_SNAP } from '../../../calendar/core/gesture.js';
import {
  getFloatingRange,
  getVisibleRange,
  shownDays,
  stepCalendarDate,
} from '../../../calendar/core/index.js';
import { type WeekDay } from '../../../calendar/core/locale.js';
import { useBrowserTimeZone } from '../../../calendar/useBrowserTimeZone.js';
import { useWidth } from '../../../calendar/useWidth.js';
import { RelationshipProvider } from '../../fields/RelationshipCell/provider.client.js';
import { getPath, setPath } from '../cells.js';
import { type Translate, useNotify } from '../notify.js';
import { useRecordPanel, useRecordPanelEvents } from '../panel/RecordPanelProvider.client.js';
import { getViewCardColumns } from '../preferences.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { type SavedDoc, useSaveRecord } from '../records/saveRecord.js';
import { type RecordRange, useRangeRecords } from '../records/useRangeRecords.js';
import { useRevealRecord } from '../records/useRevealRecord.js';
import { useViewStates } from '../states/useViewStates.js';
import { calendarUndoTarget } from '../undo/undoTarget.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { useViewWidth } from '../viewWidth.js';
import {
  CalendarDocumentEvent,
  type CalendarEventProps,
  type Row,
} from './CalendarEvent.client.js';
import { useSaveCalendarPreference } from './CalendarPreference.client.js';
import { mergePaths, useCalendarCreateDefaults } from './createDefaults.client.js';
import {
  anchoredDate,
  endOnlyRange,
  getModeLabels,
  getRangeWhere,
  resolveEventColor,
} from './data.js';
import { useCalendarTray } from './useCalendarTray.js';

const LIMIT = 1000;

export function CalendarViewClient({
  allDayExpanded: initialAllDayExpanded,
  canCreate,
  canUpdate,
  collectionSlug,
  color,
  date,
  dateOnly,
  defaultDuration,
  end,
  endDateOnly,
  Event,
  filter,
  hourHeight,
  mode: resolvedMode,
  modes,
  optionColors,
  searchIndex,
  snap,
  start,
  startRequired,
  viewSlug,
  weekStartsOn,
  workHours,
  zoom: initialZoom,
}: {
  /** Whether the all-day row opened expanded, from the user's saved preference. */
  allDayExpanded?: boolean;
  canUpdate: boolean;
  canCreate: boolean;
  collectionSlug: string;
  color?: string;
  date: string;
  dateOnly?: boolean;
  /** Minutes a click on empty time grid creates. */
  defaultDuration?: number;
  end?: string;
  endDateOnly?: boolean;
  Event?: ComponentType<CalendarEventProps>;
  filter?: Record<string, unknown>;
  /** The view's starting hour height in px, already clamped to 24–160. */
  hourHeight: number;
  mode: CalendarMode;
  modes?: CalendarMode[];
  optionColors?: Record<string, OptionColor>;
  /** The collection's lexical search index, ORed into search as ranked matches. */
  searchIndex?: string;
  snap?: number;
  start: string;
  /** The start field is required, so no record can be undated and there's no Unscheduled tray. */
  startRequired: boolean;
  viewSlug: string;
  weekStartsOn: WeekDay;
  workHours?: { end: number; start: number };
  /** The user's saved zoom steps for this `hourHeight`. */
  zoom?: number;
}) {
  const { config, getEntityConfig } = useConfig();
  const { i18n, t: translate } = useTranslation();
  const t = translate as Translate;
  const labels = useRecordLabels();
  const undo = useUndoableChange();
  const { columns } = useTableColumns();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const cardColumns = useMemo(
    () => getViewCardColumns(columns, collectionConfig.admin?.useAsTitle),
    [collectionConfig.admin?.useAsTitle, columns],
  );

  const panel = useRecordPanel();
  const saveRecord = useSaveRecord();
  const viewWidth = useViewWidth();
  const [autoDay, setAutoDay] = useState<boolean>();

  if (viewWidth !== undefined && autoDay === undefined) {
    setAutoDay(
      viewWidth === 'phone' &&
        panel.openId === undefined &&
        !searchParams.has('mode') &&
        (modes ?? ['day']).includes('day'),
    );
  } else if (autoDay && viewWidth === 'wide') {
    setAutoDay(false);
  }

  const mode: CalendarMode = autoDay && !searchParams.has('mode') ? 'day' : resolvedMode;
  const timeZone = useBrowserTimeZone();
  const notify = useNotify();
  const shownZone = useRef(timeZone);
  const measured = useWidth<HTMLDivElement>();
  const [closedWidth, setClosedWidth] = useState(measured.width);
  const panelClosed = panel.state.mode === 'closed';

  if (panelClosed && measured.width !== closedWidth) setClosedWidth(measured.width);

  const box = {
    ref: measured.ref,
    width: panelClosed || mode !== 'month' ? measured.width : (closedWidth ?? measured.width),
  };

  const days = shownDays(mode, box.width);
  const [anchor, setAnchor] = useState<string | null>(null);

  useEffect(() => {
    if (shownZone.current && timeZone && shownZone.current !== timeZone) {
      notify.success('frogbot:calendarZoneChanged', { zone: timeZone });
    }

    shownZone.current = timeZone;
  }, [notify, timeZone]);

  const createDefaults = useCalendarCreateDefaults({
    canCreate,
    date,
    dateOnly,
    end,
    endDateOnly,
    start,
    timeZone,
  });

  const normalizeRow = (row: Record<string, unknown>): Row => {
    const startValue = String(getPath(row, start) ?? '');
    const endValue = end ? String(getPath(row, end) ?? '') || undefined : undefined;
    const range =
      !startValue && endValue
        ? endOnlyRange(endValue, { dateOnly, endDateOnly, timeZone: timeZone ?? 'UTC' })
        : { end: endValue, start: startValue };

    return {
      ...row,
      ...range,
      color: color ? resolveEventColor({ optionColors, value: getPath(row, color) }) : undefined,
      id: String(row.id),
    };
  };

  const shownRange = (value: string, zone: string) => {
    const zoned = getVisibleRange({ date: value, days, mode, timeZone: zone, weekStartsOn });

    return dateOnly ? getFloatingRange(zoned) : zoned;
  };

  const visibleDate =
    anchor && timeZone && mode === 'week' && days < 7
      ? anchoredDate({ anchor, date, visible: shownRange(date, timeZone) })
      : date;

  const toRange = (value: string, zone: string): RecordRange => {
    const visible = shownRange(value, zone);
    const step = (direction: -1 | 1) =>
      shownRange(stepCalendarDate({ date: value, days, direction, mode, timeZone: zone }), zone);

    return {
      end: step(1).end,
      key: `${mode}:${days}:${visible.start}`,
      start: step(-1).start,
      visible: { end: visible.end, start: visible.start },
    };
  };

  const records = useRangeRecords({
    collectionSlug,
    filter,
    limit: LIMIT,
    neighbours:
      timeZone && box.width
        ? ([-1, 1] as const).map((direction) =>
            toRange(
              stepCalendarDate({ date: visibleDate, days, direction, mode, timeZone }),
              timeZone,
            ),
          )
        : [],
    normalize: normalizeRow,
    range: timeZone && box.width ? toRange(visibleDate, timeZone) : undefined,
    rangeWhere: (range) => getRangeWhere({ end, endOnly: true, range, start }),
    searchIndex,
    start,
  });

  const { setRows } = records;
  const rows = useMemo(() => records.data?.rows ?? [], [records.data?.rows]);
  const events = useMemo(
    () => rows.map((row) => (row.id === panel.openId ? { ...row, current: true } : row)),
    [panel.openId, rows],
  );

  const useAsTitle = collectionConfig.admin?.useAsTitle;
  const order = new Map(
    rows
      .map((row) => ({
        end: row.end ?? '',
        id: row.id,
        start: row.start,
        title: String(useAsTitle ? (getPath(row, useAsTitle) ?? '') : ''),
      }))
      .sort(
        (a, b) =>
          Date.parse(a.start) - Date.parse(b.start) ||
          Date.parse(a.end || a.start) - Date.parse(b.end || b.start) ||
          a.title.localeCompare(b.title),
      )
      .map(({ id }, index) => [id, index]),
  );

  const states = useViewStates({
    collectionConfig,
    isEmpty: records.isEmpty,
    next: records.data?.next
      ? { date: records.data.next, go: () => navigate('date', records.data?.next ?? date) }
      : undefined,
    onCreate: createDefaults ? () => panel.create(createDefaults()) : undefined,
    rangeLabel: days === 3 ? 'in these 3 days' : `this ${mode}`,
    ranged: records.data?.hasAny,
    records,
    timeZone: timeZone ?? undefined,
    variant: 'pill',
  });

  useRecordPanelEvents((event) => {
    if (event.type === 'closed' || (event.type === 'saved' && event.operation === 'create')) {
      setPending(null);
    }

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

  const navigate = (key: 'date' | 'mode', value: string, also?: Record<string, string>) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set(key, value);

    for (const [name, item] of Object.entries(also ?? {})) params.set(name, item);

    setAnchor(null);
    void router.replace(`${pathname}?${params}`);
  };

  useRevealRecord({
    collectionSlug,
    dates: [start, end],
    loaded: records.data !== undefined,
    navigate: (value) => navigate('date', value),
    rows,
  });

  const dayMode: CalendarMode = (modes ?? ['day']).includes('day') ? 'day' : 'week';
  const [allDayExpanded, setAllDayExpanded] = useState(initialAllDayExpanded ?? false);
  const [pending, setPending] = useState<{ end: string; start: string } | null>(null);
  const [zoom, setZoom] = useState(initialZoom ?? 0);
  const savePreference = useSaveCalendarPreference(collectionSlug, viewSlug);

  const openStart = rows.find((row) => row.id === panel.openId)?.start;

  useEffect(() => {
    if (panel.state.mode !== 'create') setPending(null);
    if (panel.state.mode === 'closed') setAnchor(null);
    else if (panel.state.mode === 'edit' && openStart) setAnchor(openStart);
  }, [openStart, panel.state.mode]);

  const apply = (doc: SavedDoc) => {
    const saved = normalizeRow(doc);

    setRows((current) =>
      current.map((item) => (item.id === saved.id ? { ...item, ...saved } : item)),
    );
  };

  const request = (
    kind: 'moved' | 'resized',
    row: Row,
    nextStart: string,
    nextEnd: string,
  ): Promise<SavedDoc> =>
    saveRecord({
      collectionSlug,
      depth: 1,
      id: row.id,
      patch: mergePaths(setPath(start, nextStart), ...(end ? [setPath(end, nextEnd)] : [])),
      retry: () => void change(kind, row, nextStart, nextEnd).catch(() => undefined),
    });

  const when = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      day: 'numeric',
      month: 'short',
      timeZone: dateOnly ? 'UTC' : (timeZone ?? undefined),
      weekday: 'short',
      ...(dateOnly ? {} : { hour: 'numeric', minute: '2-digit' }),
    }).format(new Date(value));

  const change = async (
    kind: 'moved' | 'resized',
    row: Row,
    nextStart: string,
    nextEnd: string,
  ): Promise<void> => {
    const before = mergePaths(
      setPath(start, getPath(row, start) ?? null),
      ...(end ? [setPath(end, getPath(row, end) ?? null)] : []),
    );

    const doc = await request(kind, row, nextStart, nextEnd);

    apply(doc);

    const title = titleOf(row);

    const { plural } = labels(collectionSlug);
    const target = calendarUndoTarget({
      dateOnly: Boolean(dateOnly),
      end: end ? nextEnd : undefined,
      locale: i18n.language,
      start: nextStart,
      timeZone: timeZone ?? undefined,
    });

    undo.offer({
      changes: [
        undo.record({
          before,
          collectionSlug,
          id: row.id,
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
              objects: plural,
            })
          : t(kind === 'moved' ? 'frogbot:toastMoved' : 'frogbot:toastResized', { target, title }),
      onUndone: () => {
        navigate('date', row.start);
        panel.open(row.id);
      },
      view: `calendar:${collectionSlug}`,
    });
  };

  const titleOf = (row: Row) =>
    formatDocTitle({ collectionConfig, data: row, dateFormat: config.admin.dateFormat, i18n });

  const tray = useCalendarTray({
    apply,
    canUpdate: canUpdate && !startRequired,
    collectionSlug,
    dateOnly,
    defaultDuration: defaultDuration ?? DEFAULT_DURATION,
    end,
    endDateOnly,
    field: cardColumns[0],
    filter,
    formatDate: when,
    normalizeRow,
    searchIndex,
    setRows,
    snap: snap ?? DEFAULT_SNAP,
    start,
    timeZone: timeZone ?? 'UTC',
    titleOf,
  });

  return (
    <RelationshipProvider>
      <div className="collection-calendar" ref={box.ref}>
        {records.data?.truncated ? (
          <div className="collection-calendar__notice">
            Showing the first {LIMIT} events in this range.
          </div>
        ) : null}
        {timeZone && box.width ? (
          <Calendar
            actions={tray.actions}
            allDayExpanded={allDayExpanded}
            aside={tray.aside}
            hourHeight={hourHeight}
            labels={{
              count: (count) =>
                `${count} ${count === 1 ? labels(collectionSlug).singular : labels(collectionSlug).plural}`,
              mode: t('frogbot:calendarMode'),
              threeDays: t('frogbot:calendarThreeDays'),
              next: t('frogbot:calendarNext'),
              previous: t('frogbot:calendarPrevious'),
              today: t('frogbot:calendarToday'),
            }}
            locale={i18n.language}
            canEdit={() => canUpdate}
            canResize={Boolean(end)}
            date={visibleDate}
            dateOnly={dateOnly}
            endDateOnly={endDateOnly}
            events={events}
            failed={records.status === 'error'}
            loading={states.loading}
            mode={mode}
            modeLabels={getModeLabels(t)}
            modes={modes}
            defaultDuration={defaultDuration}
            onCreate={
              canCreate
                ? (value) => {
                    setPending(value);
                    setAnchor(value.start);

                    panel.create(
                      mergePaths(
                        setPath(start, value.start),
                        ...(end ? [setPath(end, value.end)] : []),
                      ),
                    );
                  }
                : undefined
            }
            overlayOpen={panel.state.mode !== 'closed'}
            pending={tray.preview?.range ?? (panel.state.mode === 'create' ? pending : null)}
            pendingLabel={
              tray.preview?.label ??
              t('frogbot:calendarNewRecord', {
                label: labels(collectionSlug).singular.toLowerCase(),
              })
            }
            onMove={({ end: nextEnd, event, start: nextStart }) =>
              change('moved', event, nextStart, nextEnd)
            }
            onAllDayExpandedChange={(next) => {
              setAllDayExpanded(next);
              savePreference({ allDayExpanded: next });
            }}
            onNavigate={(value) => navigate('date', value)}
            onOpenDay={(value) => navigate('date', value, { mode: dayMode })}
            onResize={({ end: nextEnd, event, start: nextStart }) =>
              change('resized', event, nextStart, nextEnd)
            }
            onSetMode={(value) => navigate('mode', value)}
            onZoomChange={(next) => {
              setZoom(next);
              savePreference({ zoom: { hourHeight, steps: next } });
            }}
            overlay={states.overlay}
            refreshing={states.refreshing || records.status === 'loading'}
            renderEvent={(row, layout) => (
              <CalendarDocumentEvent
                Event={Event}
                cardColumns={cardColumns}
                collectionConfig={collectionConfig}
                collectionSlug={collectionSlug}
                order={order.get(row.id)}
                layout={layout}
                row={row}
                timeZone={timeZone}
              />
            )}
            selectedId={panel.openId}
            snap={snap}
            status={states.status}
            timeZone={timeZone}
            weekStartsOn={weekStartsOn}
            width={box.width}
            workHours={workHours}
            zoom={zoom}
          />
        ) : null}
        {tray.pill}
      </div>
    </RelationshipProvider>
  );
}

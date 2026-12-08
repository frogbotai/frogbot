'use client';

import { getTranslation } from '@payloadcms/translations';
import {
  RelationshipProvider,
  useConfig,
  usePathname,
  useRouter,
  useSearchParams,
  useTableColumns,
  useTranslation,
} from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';
import type { CalendarMode, OptionColor } from 'frogbot';
import type { ClientCollectionConfig, Column } from 'payload';
import type { ComponentType, CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';

import { Calendar } from '../../../calendar/Calendar.js';
import {
  getFloatingRange,
  getVisibleRange,
  stepCalendarDate,
} from '../../../calendar/core/index.js';
import { formatEventTime, type WeekDay } from '../../../calendar/core/locale.js';
import type { CalendarEventLayout } from '../../../calendar/EventChip.js';
import { useBrowserTimeZone } from '../../../calendar/useBrowserTimeZone.js';
import CheckmarkCircleIcon from '../../../icons/icons/CheckmarkCircleIcon.js';
import { FieldCell } from '../../fields/FieldCell/index.client.js';
import { getPath, setPath } from '../cells.js';
import { type Translate } from '../notify.js';
import {
  toggleRecord,
  useRecordPanel,
  useRecordPanelEvents,
} from '../panel/RecordPanelProvider.client.js';
import { getViewCardColumns } from '../preferences.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { type SavedDoc, useSaveRecord } from '../records/saveRecord.js';
import { getUseAsDone, isRecordDone, recordClassName } from '../records/state.js';
import { type RecordRange, useRangeRecords } from '../records/useRangeRecords.js';
import { useViewStates } from '../states/useViewStates.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { useViewWidth } from '../viewWidth.js';
import { useSaveCalendarPreference } from './CalendarPreference.client.js';
import { getRangeWhere, resolveEventColor } from './data.js';

const LIMIT = 1000;

type Row = Record<string, unknown> & {
  color?: string;
  end?: string;
  id: string;
  start: string;
};

function mergePaths(...values: Record<string, unknown>[]): Record<string, unknown> {
  return values.reduce<Record<string, unknown>>((result, value) => {
    for (const [key, item] of Object.entries(value)) {
      result[key] =
        item && typeof item === 'object' && !Array.isArray(item)
          ? mergePaths(
              (result[key] as Record<string, unknown>) ?? {},
              item as Record<string, unknown>,
            )
          : item;
    }

    return result;
  }, {});
}

/** What a view's custom `components.Event` receives for each chip. */
export type CalendarEventProps = {
  /** How the chip is drawn: a `grid` chip in week and day, a month `line`, or an all-day `bar`. */
  layout?: CalendarEventLayout;
  /** The document, with its start, end and color resolved. */
  row: Row;
  /** The event's time in the viewer's clock: `9 – 9:30a`, or `11p ↦` and `↦ 2a` across midnight. */
  timeLabel: string;
};

const isEmptyArray = (value: unknown) => Array.isArray(value) && value.length === 0;

function timeLabelFor(
  row: Row,
  layout: CalendarEventLayout | undefined,
  options: { locale: string; timeZone: string },
) {
  const start = formatEventTime(row.start, undefined, options);

  if (layout?.variant === 'line') return start;

  const grid = layout?.variant === 'grid' ? layout : undefined;

  if (grid?.startsBefore && grid.endsAfter) return '↦';

  if (grid?.startsBefore && row.end) return `↦ ${formatEventTime(row.end, undefined, options)}`;

  if (grid?.endsAfter) return `${start} ↦`;

  if (grid?.density === 'compact') return start;

  return formatEventTime(row.start, row.end, options);
}

function CalendarDocumentEvent({
  cardColumns,
  collectionConfig,
  collectionSlug,
  Event,
  layout,
  row,
  timeZone,
}: {
  cardColumns: Column[];
  collectionConfig: ClientCollectionConfig;
  collectionSlug: string;
  Event?: ComponentType<CalendarEventProps>;
  layout?: CalendarEventLayout;
  row: Row;
  timeZone: string;
}) {
  const panel = useRecordPanel();
  const selected = panel.openId === String(row.id);
  const done = isRecordDone(row, getUseAsDone(collectionConfig));
  const { i18n } = useTranslation();
  const { config } = useConfig();
  const title = formatDocTitle({
    collectionConfig,
    data: row,
    dateFormat: config.admin.dateFormat,
    i18n,
  });

  const grid = layout?.variant === 'grid' ? layout : undefined;
  const options = { locale: i18n.language, timeZone };
  const timeLabel = timeLabelFor(row, layout, options);
  const range = formatEventTime(row.start, row.end, options);
  const filled = cardColumns.filter(({ accessor }) => {
    const value = getPath(row, accessor);

    return value !== null && value !== undefined && value !== '' && !isEmptyArray(value);
  });

  const fields = grid ? (grid.fieldRows > 0 ? filled : []) : layout ? [] : cardColumns;
  const labelOf = ({ accessor, field }: Column) =>
    getTranslation(('label' in field ? field.label : undefined) || accessor, i18n);

  const icon =
    done && !grid?.narrow ? (
      <CheckmarkCircleIcon className="fb-record__done-icon" size={14} />
    ) : null;

  return (
    <div
      aria-current={selected || undefined}
      className={recordClassName({ done, selected })}
      data-record-id={String(row.id)}
      onAuxClick={(event) => event.button === 1 && panel.open(row.id, event.nativeEvent)}
      onClick={(event) => toggleRecord(panel, row.id, event.nativeEvent)}
      role="presentation"
      title={[title, layout?.variant === 'bar' ? undefined : range, ...fields.map(labelOf)]
        .filter(Boolean)
        .join(', ')}
    >
      {Event ? (
        <Event layout={layout} row={row} timeLabel={timeLabel} />
      ) : layout?.variant === 'line' ? (
        <div className="collection-calendar__line">
          <span aria-hidden className="collection-calendar__dot" />
          <span className="collection-calendar__time">{timeLabel}</span>
          <span className="collection-calendar__title">
            {icon} {title}
          </span>
        </div>
      ) : layout?.variant === 'bar' ? (
        <div className="collection-calendar__line">
          <span className="collection-calendar__title">
            {icon} {title}
          </span>
        </div>
      ) : grid?.density === 'compact' ? (
        <div className="collection-calendar__line">
          <span className="collection-calendar__title">
            {icon} {title}
          </span>
          <span className="collection-calendar__time">· {timeLabel}</span>
        </div>
      ) : (
        <>
          <div
            className={`collection-calendar__title${grid ? ' collection-calendar__title--clamp' : ''}`}
            style={
              grid
                ? ({
                    '--collection-calendar-lines': Math.max(
                      1,
                      grid.lines - (fields.length ? 1 : 0),
                    ),
                  } as CSSProperties)
                : undefined
            }
          >
            {icon} {title}
          </div>
          {layout ? <div className="collection-calendar__range">{timeLabel}</div> : null}
          {fields.length ? (
            <div className="collection-calendar__fields">
              {fields.map((column) => (
                <span
                  className="collection-calendar__field-value"
                  key={column.accessor}
                  title={labelOf(column)}
                >
                  <FieldCell
                    cellData={getPath(row, column.accessor)}
                    collectionSlug={collectionSlug}
                    field={column.field}
                    link={false}
                    rowData={row}
                    viewType="calendar"
                  />
                </span>
              ))}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

export function CalendarViewClient({
  allDayExpanded: initialAllDayExpanded,
  canCreate,
  canUpdate,
  collectionSlug,
  color,
  date,
  dateOnly,
  end,
  endDateOnly,
  Event,
  filter,
  hourHeight,
  mode,
  modes,
  optionColors,
  searchIndex,
  snap,
  start,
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
  const timeZone = useBrowserTimeZone();
  const normalizeRow = (row: Record<string, unknown>): Row => ({
    ...row,
    color: color ? resolveEventColor({ optionColors, value: getPath(row, color) }) : undefined,
    end: end ? String(getPath(row, end) ?? '') || undefined : undefined,
    id: String(row.id),
    start: String(getPath(row, start)),
  });

  const shownRange = (value: string, zone: string) => {
    const zoned = getVisibleRange({ date: value, mode, timeZone: zone, weekStartsOn });

    return dateOnly ? getFloatingRange(zoned) : zoned;
  };

  const toRange = (value: string, zone: string): RecordRange => {
    const visible = shownRange(value, zone);
    const step = (direction: -1 | 1) =>
      shownRange(stepCalendarDate({ date: value, direction, mode, timeZone: zone }), zone);

    return {
      end: step(1).end,
      key: `${mode}:${visible.start}`,
      start: step(-1).start,
      visible: { end: visible.end, start: visible.start },
    };
  };

  const records = useRangeRecords({
    collectionSlug,
    filter,
    limit: LIMIT,
    neighbours: timeZone
      ? ([-1, 1] as const).map((direction) =>
          toRange(stepCalendarDate({ date, direction, mode, timeZone }), timeZone),
        )
      : [],
    normalize: normalizeRow,
    range: timeZone ? toRange(date, timeZone) : undefined,
    rangeWhere: (range) => getRangeWhere({ end, range, start }),
    searchIndex,
    start,
  });

  const { setRows } = records;
  const rows = records.data?.rows ?? [];
  const states = useViewStates({
    collectionConfig,
    isEmpty: records.isEmpty,
    next: records.data?.next
      ? { date: records.data.next, go: () => navigate('date', records.data?.next ?? date) }
      : undefined,
    onCreate: canCreate ? () => panel.create({}) : undefined,
    rangeLabel: `this ${mode}`,
    ranged: records.data?.hasAny,
    records,
    timeZone: timeZone ?? undefined,
    variant: 'pill',
  });

  useRecordPanelEvents((event) => {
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

    void router.replace(`${pathname}?${params}`);
  };

  const dayMode: CalendarMode = (modes ?? ['day']).includes('day') ? 'day' : 'week';
  const [allDayExpanded, setAllDayExpanded] = useState(initialAllDayExpanded ?? false);
  const [zoom, setZoom] = useState(initialZoom ?? 0);
  const savePreference = useSaveCalendarPreference(collectionSlug, viewSlug);

  const viewWidth = useViewWidth();
  const opensOnDay =
    viewWidth === 'phone' &&
    !searchParams.has('mode') &&
    mode !== 'day' &&
    (modes ?? ['day']).includes('day');

  useEffect(() => {
    if (opensOnDay) navigate('mode', 'day');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when a phone-wide view is first measured
  }, [opensOnDay]);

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

    const title = formatDocTitle({
      collectionConfig,
      data: row,
      dateFormat: config.admin.dateFormat,
      i18n,
    });

    const { plural } = labels(collectionSlug);
    const target = kind === 'moved' ? when(nextStart) : when(nextEnd);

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

  return (
    <RelationshipProvider>
      <div className="collection-calendar">
        {records.data?.truncated ? (
          <div className="collection-calendar__notice">
            Showing the first {LIMIT} events in this range.
          </div>
        ) : null}
        {timeZone ? (
          <Calendar
            allDayExpanded={allDayExpanded}
            hourHeight={hourHeight}
            labels={{
              modes: {
                day: t('frogbot:calendarDay'),
                month: t('frogbot:calendarMonth'),
                week: t('frogbot:calendarWeek'),
              },
              next: t('frogbot:calendarNext'),
              previous: t('frogbot:calendarPrevious'),
              today: t('frogbot:calendarToday'),
            }}
            locale={i18n.language}
            canEdit={() => canUpdate}
            canResize={Boolean(end)}
            date={date}
            dateOnly={dateOnly}
            endDateOnly={endDateOnly}
            events={rows}
            loading={states.loading}
            mode={mode}
            modes={modes}
            onCreate={
              canCreate
                ? (value) =>
                    panel.create(
                      mergePaths(
                        setPath(start, value.start),
                        ...(end ? [setPath(end, value.end)] : []),
                      ),
                    )
                : undefined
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
            refreshing={states.refreshing}
            renderEvent={(row, layout) => (
              <CalendarDocumentEvent
                Event={Event}
                cardColumns={cardColumns}
                collectionConfig={collectionConfig}
                collectionSlug={collectionSlug}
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
            workHours={workHours}
            zoom={zoom}
          />
        ) : null}
      </div>
    </RelationshipProvider>
  );
}

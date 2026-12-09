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
import { useMemo, useState } from 'react';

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
import { useRevealRecord } from '../records/useRevealRecord.js';
import { useViewStates } from '../states/useViewStates.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { useViewWidth } from '../viewWidth.js';
import { useSaveCalendarPreference } from './CalendarPreference.client.js';
import { getModeLabels, getRangeWhere, resolveEventColor } from './data.js';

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

type CalendarEventProps = { row: Row } & Partial<CalendarEventLayout>;

function CalendarDocumentEvent({
  cardColumns,
  collectionConfig,
  collectionSlug,
  Event,
  layout,
  order,
  row,
  timeZone,
}: {
  cardColumns: Column[];
  collectionConfig: ClientCollectionConfig;
  collectionSlug: string;
  Event?: ComponentType<CalendarEventProps>;
  layout?: CalendarEventLayout;
  order?: number;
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
  const time = layout
    ? {
        range: formatEventTime(row.start, row.end, { locale: i18n.language, timeZone }),
        start: formatEventTime(row.start, undefined, { locale: i18n.language, timeZone }),
      }
    : undefined;

  const fields = grid ? cardColumns.slice(0, grid.fieldRows) : layout ? [] : cardColumns;
  const icon =
    done && !grid?.narrow ? (
      <CheckmarkCircleIcon className="fb-record__done-icon" size={14} />
    ) : null;

  return (
    <div
      className={recordClassName({ done, selected })}
      data-record-id={String(row.id)}
      data-record-order={order}
      onAuxClick={(event) => event.button === 1 && panel.open(row.id, event.nativeEvent)}
      onClick={(event) => toggleRecord(panel, row.id, event.nativeEvent)}
      role="presentation"
      title={time ? `${title}, ${time.range}` : undefined}
    >
      {Event ? (
        <Event row={row} {...layout} />
      ) : layout?.variant === 'line' ? (
        <div className="collection-calendar__line">
          <span aria-hidden className="collection-calendar__dot" />
          <span className="collection-calendar__time">{time?.start}</span>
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
          <span className="collection-calendar__time">· {time?.start}</span>
        </div>
      ) : (
        <>
          <div
            className={`collection-calendar__title${grid ? ' collection-calendar__title--clamp' : ''}`}
            style={
              grid
                ? ({
                    '--collection-calendar-lines': Math.max(1, grid.lines - fields.length),
                  } as CSSProperties)
                : undefined
            }
          >
            {icon} {title}
          </div>
          {time ? <div className="collection-calendar__range">{time.range}</div> : null}
          {fields.map(({ accessor, field }) => (
            <div className="collection-calendar__field" key={accessor}>
              <span className="collection-calendar__field-label">
                {getTranslation(('label' in field ? field.label : undefined) || accessor, i18n)}
              </span>
              <span className="collection-calendar__field-value">
                <FieldCell
                  cellData={getPath(row, accessor)}
                  collectionSlug={collectionSlug}
                  field={field}
                  link={false}
                  rowData={row}
                  viewType="calendar"
                />
              </span>
            </div>
          ))}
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
  mode: resolvedMode,
  modes,
  optionColors,
  searchIndex,
  snap,
  start,
  viewSlug,
  weekStartsOn,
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
  mode: CalendarMode;
  modes?: CalendarMode[];
  optionColors?: Record<string, OptionColor>;
  /** The collection's lexical search index, ORed into search as ranked matches. */
  searchIndex?: string;
  snap?: number;
  start: string;
  viewSlug: string;
  weekStartsOn: WeekDay;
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

  useRevealRecord({
    collectionSlug,
    dates: [start, end],
    loaded: records.data !== undefined,
    navigate: (value) => navigate('date', value),
    rows,
  });

  const dayMode: CalendarMode = (modes ?? ['day']).includes('day') ? 'day' : 'week';
  const [allDayExpanded, setAllDayExpanded] = useState(initialAllDayExpanded ?? false);
  const savePreference = useSaveCalendarPreference(collectionSlug, viewSlug);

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
            canEdit={() => canUpdate}
            canResize={Boolean(end)}
            date={date}
            dateOnly={dateOnly}
            endDateOnly={endDateOnly}
            events={events}
            loading={states.loading}
            mode={mode}
            modeLabels={getModeLabels(t)}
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
            overlay={states.overlay}
            refreshing={states.refreshing}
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
          />
        ) : null}
      </div>
    </RelationshipProvider>
  );
}

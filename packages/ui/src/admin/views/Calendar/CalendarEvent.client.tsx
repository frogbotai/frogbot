'use client';

import { getTranslation } from '@payloadcms/translations';
import { useConfig, useTranslation } from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';
import type { ClientCollectionConfig, Column } from 'payload';
import type { ComponentType, CSSProperties } from 'react';

import { formatEventTime } from '../../../calendar/core/locale.js';
import type { CalendarEventLayout } from '../../../calendar/EventChip.js';
import CheckmarkCircleIcon from '../../../icons/icons/CheckmarkCircleIcon.js';
import { FieldCell } from '../../fields/FieldCell/index.client.js';
import { getPath } from '../cells.js';
import { toggleRecord, useRecordPanel } from '../panel/RecordPanelProvider.client.js';
import { getUseAsDone, isRecordDone, recordClassName } from '../records/state.js';
import { timeLabelFor } from './timeLabel.js';

export type Row = Record<string, unknown> & {
  color?: string;
  end?: string;
  id: string;
  start: string;
};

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

export function CalendarDocumentEvent({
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
  /** The chip's place in the visible order, for the panel's previous and next. */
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
      className={recordClassName({ done, selected })}
      data-record-id={String(row.id)}
      data-record-order={order}
      data-record-title={title}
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

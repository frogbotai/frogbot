'use client';

import CalendarIcon from '../../../../icons/icons/CalendarIcon.js';
import {
  formatRecordDate,
  formatRecordDateRange,
  type RecordDateField,
} from '../../../fields/formatRecordDate.js';
import { useRecordDateContext } from '../../../fields/ViewerTime/index.client.js';
import { getPath } from '../../cells.js';
import { resolveFieldAtPath } from '../../fieldPath.js';
import type { CardRow } from '../RecordCard.js';
import { useCardContext } from './CardContext.client.js';
import { cardDateTone } from './cardFields.js';

/**
 * A due date as every view writes it ("Dec 11", "Tomorrow", the field's own `displayFormat`
 * first), with the time only today or tomorrow ("Today 3 PM"), after a calendar icon. Red once it passes, amber today and tomorrow,
 * muted on a done record. With `start` on another day it reads as a range: "Dec 7 – 11".
 */
export function DueDate({
  field: path,
  row,
  start,
}: {
  /** The due date field's dot path. */
  field: string;
  row: CardRow;
  /** A start date field, shown as the range's first day. */
  start?: string;
}) {
  const { collectionConfig, isDone, useAsDone } = useCardContext();
  const context = useRecordDateContext();
  const field = resolveFieldAtPath(collectionConfig.fields, path)?.field;

  if (field?.type !== 'date') return null;

  const done = useAsDone ? isDone(row) : false;
  const dateField = { ...field, accessor: path } as RecordDateField;
  const date = formatRecordDate(getPath(row, path), {
    ...context,
    card: true,
    done,
    field: dateField,
    row,
  });

  if (!date) return null;

  const startField = start ? resolveFieldAtPath(collectionConfig.fields, start)?.field : undefined;
  const range =
    start && startField?.type === 'date'
      ? formatRecordDateRange(
          {
            field: { ...startField, accessor: start } as RecordDateField,
            value: getPath(row, start),
          },
          { field: dateField, value: getPath(row, path) },
          { ...context, row },
        )
      : undefined;

  const appearance = dateField.admin?.date?.pickerAppearance;
  const dated = appearance !== 'monthOnly' && appearance !== 'timeOnly';
  const passed =
    appearance === 'dayAndTime' && Date.parse(date.dateTime) < new Date(context.now).getTime();

  const tone = done ? 'done' : dated ? cardDateTone({ days: date.days, done, passed }) : 'normal';

  return (
    <span className={`fb-card__date fb-card__date--${tone}`} data-field={path}>
      <CalendarIcon aria-hidden size={12} />
      <time dateTime={date.dateTime}>{range ?? date.text}</time>
    </span>
  );
}

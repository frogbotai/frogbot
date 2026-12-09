'use client';

import { formatRecordDate, type RecordDateField } from '../../fields/formatRecordDate.js';
import { useRecordDateContext } from '../../fields/ViewerTime/index.client.js';

/**
 * A row's date, written as every view writes it, in the zone a `timezone: true` field was saved
 * in, else the viewer's, and relative to the request time, so the server and the browser agree on
 * "Today" and on what has passed. A row with no date keeps an empty cell, so the facts beside it
 * stay in their columns.
 */
export function RowDate({
  done,
  field,
  savedTimeZone,
  value,
}: {
  done?: boolean;
  field: RecordDateField;
  savedTimeZone?: unknown;
  value: unknown;
}) {
  const date = formatRecordDate(value, {
    ...useRecordDateContext(),
    done,
    field,
    row: field.name ? { [`${field.name}_tz`]: savedTimeZone } : undefined,
  });

  return (
    <time
      className={`fb-query-widget__date${date?.overdue ? ' fb-query-widget__date--overdue' : ''}`}
      dateTime={date?.dateTime}
    >
      {date?.text}
    </time>
  );
}

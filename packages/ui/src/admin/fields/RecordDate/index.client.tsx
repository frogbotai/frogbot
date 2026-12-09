'use client';

import './index.css';

import { DefaultCell, useConfig } from '@payloadcms/ui';
import type { ClientField, DefaultCellComponentProps } from 'payload';

import { useDoneRecord } from '../../views/records/DoneRecords.client.js';
import { getUseAsDone, isRecordDone } from '../../views/records/state.js';
import { formatRecordDate, type RecordDateField } from '../formatRecordDate.js';
import { useRecordDateContext } from '../ViewerTime/index.client.js';

/**
 * A date cell as every FrogBot view writes it (`formatRecordDate`), in a `<time>`, red once it
 * passes on a record that isn't done. A board card hides the time as its due date does. Keeps the default cell's link and click. Nothing for no date.
 */
export function RecordDateCell(props: DefaultCellComponentProps) {
  const { getEntityConfig } = useConfig();
  const context = useRecordDateContext();
  const markedDone = useDoneRecord(props.rowData?.id);
  const collectionConfig = props.collectionSlug
    ? getEntityConfig({ collectionSlug: props.collectionSlug })
    : undefined;

  const useAsDone = collectionConfig ? getUseAsDone(collectionConfig) : undefined;

  const date = formatRecordDate(props.cellData, {
    ...context,
    card: props.viewType === 'board',
    done: useAsDone ? markedDone || isRecordDone(props.rowData, useAsDone) : undefined,
    field: props.field as RecordDateField,
    row: props.rowData,
  });

  if (!date) return null;

  return (
    <DefaultCell
      {...props}
      cellData={
        <time
          className={`fb-record-date${date.overdue ? ' fb-record-date--overdue' : ''}`}
          dateTime={date.dateTime}
        >
          {date.text}
        </time>
      }
      field={{ ...props.field, type: 'text' } as ClientField}
    />
  );
}

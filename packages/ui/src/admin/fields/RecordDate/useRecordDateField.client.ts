'use client';

import { useConfig, useFormFields, useTranslation } from '@payloadcms/ui';
import type { ClientField, DateFieldClient } from 'payload';

import { weekStartFor } from '../../../calendar/core/locale.js';
import { readDateSettings, type RecordDateField, recordDatePattern } from '../formatRecordDate.js';

/**
 * A date field as the date pickers FrogBot renders show it: its input in the shared pattern
 * (`recordDatePattern`), and its calendar starting on `admin.weekStartsOn`, else the locale's first
 * day. The field's own `admin.date.overrides` still win. Any other field comes back as given.
 */
export function useRecordDateField(field: ClientField, path: string): ClientField {
  const value = useFormFields(([fields]) => (field.type === 'date' ? fields[path]?.value : null));
  const { config } = useConfig();
  const { i18n } = useTranslation();

  if (field.type !== 'date') return field;

  const { dateFormat, weekStartsOn } = readDateSettings(config.admin);
  const date = (field.admin?.date ?? {}) as { overrides?: object };

  return {
    ...field,
    admin: {
      ...field.admin,
      date: {
        ...date,
        displayFormat: recordDatePattern(field as RecordDateField, {
          dateFormat,
          locale: i18n.language,
          now: new Date(),
          value,
        }),
        overrides: {
          calendarStartDay: weekStartFor(i18n.language, {
            configured: weekStartsOn,
            dateFNS: i18n.dateFNS,
          }),
          ...date.overrides,
        },
      },
    },
  } as DateFieldClient;
}

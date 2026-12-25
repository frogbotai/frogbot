'use client';

import { useConfig, useField, useTranslation } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';

import { type WeekDay, weekStartFor } from '../../../../calendar/core/locale.js';
import {
  formatRecordDate,
  readDateSettings,
  type RecordDateField,
} from '../../../fields/formatRecordDate.js';
import { useRecordDateContext } from '../../../fields/ViewerTime/index.client.js';
import { CellPopover } from './CellPopover.client.js';
import { dateValue, localDayKey, parseDateInput, pickedDateValue, readDay } from './dateInput.js';
import type { CellMenuDone } from './OptionMenu.client.js';

type DateField = ClientField & {
  admin?: { date?: { pickerAppearance?: string } };
  required?: boolean;
  timezone?: unknown;
};

function isDayOnly(field: ClientField): boolean {
  const { admin, type } = field as DateField;

  return (
    type === 'date' && [undefined, 'default', 'dayOnly'].includes(admin?.date?.pickerAppearance)
  );
}

/**
 * Whether a date field edits through `DateMenu`: a day, or a day and time, saved in the viewer's
 * zone. `timeOnly`, `monthOnly` and timezone fields keep Payload's own picker.
 */
export function isDateMenuField(field: ClientField): boolean {
  const { admin, timezone, type } = field as DateField;

  return (
    type === 'date' &&
    !timezone &&
    (isDayOnly(field) || admin?.date?.pickerAppearance === 'dayAndTime')
  );
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function monthDays(month: Date, weekStart: WeekDay): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = addDays(first, -((first.getDay() - weekStart + 7) % 7));

  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

function timeOf(date: Date | undefined): string {
  if (!date) return '09:00';

  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * The menu a date cell edits with, anchored under the cell (above when fewer than 340 px remain):
 * Today, Tomorrow, Next week and, for an optional field, Clear; a field to type "dec 12",
 * "tomorrow" or "+3"; the month; and a time for `dayAndTime` fields. A day-only field saves on
 * the day picked; a field with a time saves on Enter or when the menu closes. Esc keeps the old
 * value.
 */
export function DateMenu({
  cell,
  field,
  initialQuery,
  onDismiss,
  onPick,
  path,
  settling,
}: {
  cell: HTMLElement | null;
  field: ClientField;
  /** Text typed on the cell to start the edit, which seeds the menu's filter. */
  initialQuery?: string;
  /** Closes the menu on a click outside or Esc, where no cell editor does it. */
  onDismiss?: () => void;
  onPick: (done: CellMenuDone) => void;
  path: string;
  settling: boolean;
}) {
  const dateField = field as DateField;
  const pickerAppearance = dateField.admin?.date?.pickerAppearance;
  const withTime = pickerAppearance === 'dayAndTime';
  const { i18n } = useTranslation();
  const dateContext = useRecordDateContext();
  const { config } = useConfig();
  const weekStart = weekStartFor(i18n.language, {
    configured: readDateSettings(config.admin).weekStartsOn,
    dateFNS: i18n.dateFNS,
  });

  const weekdays = [...WEEKDAYS.slice(weekStart), ...WEEKDAYS.slice(0, weekStart)];
  const { setValue, value } = useField<null | string>({ path });
  const selected = readDay(value, { dayOnly: pickerAppearance === 'dayOnly' });
  const [month, setMonth] = useState(() => selected ?? new Date());
  const [text, setText] = useState(initialQuery ?? '');
  const [invalid, setInvalid] = useState(false);
  const [time, setTime] = useState(() => timeOf(selected));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const today = new Date();
  const monthLabel = new Intl.DateTimeFormat(i18n.language, {
    month: 'long',
    year: 'numeric',
  }).format(month);

  const focusInput = useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node;
      if (node && !settling) node.focus();
    },
    [settling],
  );

  useEffect(() => {
    if (initialQuery) setText(initialQuery);
  }, [initialQuery]);

  const choose = (day: Date | null, done?: CellMenuDone) => {
    setValue(day ? pickedDateValue(day, { pickerAppearance, time }) : null);
    if (day) setMonth(day);
    if (done || !withTime || !day) onPick(done ?? 'saved');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      onPick(event.shiftKey ? 'prev' : 'next');

      return;
    }

    if (event.key !== 'Enter') return;

    event.preventDefault();
    event.stopPropagation();

    if (event.target !== inputRef.current || !text.trim()) {
      onPick('saved');

      return;
    }

    const day = parseDateInput(text, today);

    setInvalid(!day);
    if (day) choose(day, 'saved');
  };

  if (settling) {
    return (
      <span className="fb-cell-menu__value">
        {formatRecordDate(value, { ...dateContext, field: field as RecordDateField })?.text ?? ''}
      </span>
    );
  }

  if (!cell) return null;

  const nextMonday = addDays(today, (8 - today.getDay()) % 7 || 7);
  const quick = [
    { day: today, label: 'Today' },
    { day: addDays(today, 1), label: 'Tomorrow' },
    { day: nextMonday, label: 'Next week' },
  ];

  return (
    <CellPopover
      cell={cell}
      className="fb-cell-menu fb-date-menu"
      flipBelow={340}
      onDismiss={onDismiss}
    >
      <div className="fb-date-menu__body" onKeyDown={onKeyDown}>
        <div className="fb-date-menu__quick">
          {quick.map(({ day, label }) => (
            <button
              className="fb-date-menu__chip fb-slide-up-1"
              key={label}
              onClick={() => choose(day, 'saved')}
              type="button"
            >
              {label}
            </button>
          ))}
          {dateField.required ? null : (
            <button
              className="fb-date-menu__chip fb-slide-up-1"
              onClick={() => choose(null)}
              type="button"
            >
              Clear
            </button>
          )}
        </div>
        <input
          aria-invalid={invalid || undefined}
          aria-label="Type a date"
          className="fb-cell-menu__filter"
          data-invalid={invalid ? '' : undefined}
          onAnimationEnd={() => setInvalid(false)}
          onChange={(event) => setText(event.target.value)}
          placeholder="dec 12, tomorrow or +3"
          ref={focusInput}
          value={text}
        />
        <div className="fb-date-menu__month">
          <button
            aria-label="Previous month"
            className="fb-date-menu__nav fb-slide-left-1"
            onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
            type="button"
          >
            ‹
          </button>
          <span>{monthLabel}</span>
          <button
            aria-label="Next month"
            className="fb-date-menu__nav fb-slide-right-1"
            onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
            type="button"
          >
            ›
          </button>
        </div>
        <div className="fb-date-menu__grid" role="grid">
          {weekdays.map((day, index) => (
            <span aria-hidden className="fb-date-menu__weekday" key={index}>
              {day}
            </span>
          ))}
          {monthDays(month, weekStart).map((day) => (
            <button
              aria-pressed={selected !== undefined && localDayKey(day) === localDayKey(selected)}
              className="fb-date-menu__day fb-slide-none"
              data-outside={day.getMonth() !== month.getMonth() ? '' : undefined}
              data-today={localDayKey(day) === localDayKey(today) ? '' : undefined}
              key={localDayKey(day)}
              onClick={() => choose(day)}
              type="button"
            >
              {day.getDate()}
            </button>
          ))}
        </div>
        {withTime ? (
          <input
            aria-label="Time"
            className="fb-cell-menu__filter"
            onChange={(event) => {
              setTime(event.target.value);
              if (selected) setValue(dateValue(selected, { time: event.target.value }));
            }}
            type="time"
            value={time}
          />
        ) : null}
      </div>
    </CellPopover>
  );
}

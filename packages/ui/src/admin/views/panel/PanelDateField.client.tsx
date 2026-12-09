'use client';

import './PanelPickers.css';

import { getTranslation } from '@payloadcms/translations';
import { DatePicker, FieldError, FieldLabel, useField, useTranslation } from '@payloadcms/ui';
import type { DateFieldClient, DayPickerProps, SharedProps, TimePickerProps } from 'payload';
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { Translate } from '../notify.js';
import { nearestStep, pairRange, parseTypedDate, pickedValue, quickPicks } from './datePicks.js';

export type PanelDateFieldProps = {
  field: DateFieldClient;
  path: string;
  /** The other end of a calendar or timeline view's range, kept in order with this one. */
  range?: { other: string; role: 'end' | 'start' };
  readOnly?: boolean;
};

type ContainerProps = { children?: ReactNode; className?: string };

const toDate = (value: unknown): Date | null =>
  typeof value === 'string' || value instanceof Date ? new Date(value) : null;

/**
 * A date property row: Payload's date picker with a header of quick picks (Today, Tomorrow, Next
 * week, +1 week and Clear when the field isn't required) and a box that reads typed dates such as
 * "fri 3pm" on Enter. The time list opens centered on the selected time, or the nearest step.
 * When the field is one end of a calendar or timeline range, a start moved past the end moves the
 * end by as much, and an end set before the start swaps the two.
 */
export function PanelDateField({ field, path, range, readOnly = false }: PanelDateFieldProps) {
  const { i18n } = useTranslation();
  const { setValue, showError, value } = useField<null | string>({ path });
  const other = useField<null | string>({ path: range?.other ?? path });
  const [generation, setGeneration] = useState(0);
  const date = (field.admin?.date ?? {}) as DayPickerProps & SharedProps & TimePickerProps;
  const appearance = date.pickerAppearance ?? 'default';
  const withTime = appearance === 'dayAndTime';
  const step = date.timeIntervals ?? 30;
  const required = Boolean(field.required);
  const current = toDate(value);
  const id = path.replace(/\./g, '__');
  const inputId = `field-${id}-input`;

  const save = useCallback(
    (next: Date | null) => {
      if (!range || !next) {
        setValue(next ? next.toISOString() : null);

        return;
      }

      const otherDate = toDate(other.value);
      const pair = pairRange(
        range.role === 'start'
          ? { changed: 'start', end: otherDate, previous: current, start: next }
          : { changed: 'end', end: next, previous: current, start: otherDate },
      );

      const mine = range.role === 'start' ? pair.start : pair.end;
      const theirs = range.role === 'start' ? pair.end : pair.start;

      setValue(mine ? mine.toISOString() : null);
      if (theirs?.getTime() !== otherDate?.getTime()) {
        other.setValue(theirs ? theirs.toISOString() : null);
      }
    },
    [current, other, range, setValue],
  );

  const pick = (next: Date | null) => {
    save(next);
    setGeneration((count) => count + 1);
  };

  const target = nearestStep(current ?? new Date(), step);
  const header = useRef({ current, onPick: pick, required, withTime });
  header.current = { current, onPick: pick, required, withTime };

  const Container = useCallback(
    ({ children, className }: ContainerProps) => (
      <PickerHeader className={className} state={header.current}>
        {children}
      </PickerHeader>
    ),
    [],
  );

  const placeholder = (field.admin as { placeholder?: Record<string, string> | string } | undefined)
    ?.placeholder;

  return (
    <div
      className={[
        'field-type',
        'date-time-field',
        'fb-panel-date',
        showError && 'error',
        readOnly && 'read-only',
      ]
        .filter(Boolean)
        .join(' ')}
      id={`field-${id}`}
    >
      <FieldLabel
        htmlFor={inputId}
        label={field.label}
        localized={field.localized}
        path={path}
        required={required}
      />
      <div className="field-type__wrap" id={`field-${id}-wrap`}>
        <FieldError path={path} showError={showError} />
        <DatePicker
          {...date}
          id={inputId}
          key={generation}
          onChange={(next) => save(next ?? null)}
          overrides={{
            ...date.overrides,
            calendarContainer: Container,
            id: inputId,
            timeClassName: (time: Date) =>
              time.getHours() === target.hours && time.getMinutes() === target.minutes
                ? 'fb-panel-date__time--target'
                : '',
          }}
          placeholder={placeholder ? String(getTranslation(placeholder, i18n)) : undefined}
          readOnly={readOnly}
          value={value ?? undefined}
        />
      </div>
    </div>
  );
}

type HeaderState = {
  current: Date | null;
  onPick: (date: Date | null) => void;
  required: boolean;
  withTime: boolean;
};

function PickerHeader({ children, className, state }: ContainerProps & { state: HeaderState }) {
  const { current, onPick, required, withTime } = state;
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const root = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState('');
  const [invalid, setInvalid] = useState(false);
  const now = new Date();
  const picks = quickPicks({ current, now, required, withTime });

  useEffect(() => {
    const list = root.current?.querySelector<HTMLElement>('.react-datepicker__time-list');
    if (!list) return;

    const center = () => {
      const item = list.querySelector<HTMLElement>(
        '.fb-panel-date__time--target, .react-datepicker__time-list-item--selected',
      );

      if (!item) return;
      const [box, row] = [list.getBoundingClientRect(), item.getBoundingClientRect()];
      list.scrollTop += row.top + row.height / 2 - (box.top + box.height / 2);
    };

    const resize = new ResizeObserver(center);
    const stop = () => resize.disconnect();
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(center);
    });

    resize.observe(list);
    list.addEventListener('pointerdown', stop, { once: true });
    list.addEventListener('wheel', stop, { once: true });

    return () => {
      cancelAnimationFrame(frame);
      stop();
      list.removeEventListener('pointerdown', stop);
      list.removeEventListener('wheel', stop);
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    const parsed = parseTypedDate(typed, { base: current, locale: i18n.language, now, withTime });

    if (!parsed) {
      setInvalid(false);
      requestAnimationFrame(() => setInvalid(true));

      return;
    }

    const time = parsed.hasTime
      ? { hours: parsed.date.getHours(), minutes: parsed.date.getMinutes() }
      : current
        ? { hours: current.getHours(), minutes: current.getMinutes() }
        : undefined;

    onPick(pickedValue(parsed.date, { time, withTime }));
  };

  return (
    <div className={`${className ?? ''} fb-panel-date__picker`} ref={root} role="dialog">
      <div className="fb-panel-date__header">
        <input
          aria-invalid={invalid || undefined}
          aria-label={t('frogbot:panelDateType')}
          className={`fb-panel-date__typed${invalid ? ' fb-panel-date__typed--invalid' : ''}`}
          onAnimationEnd={() => setInvalid(false)}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('frogbot:panelDateTypeHint')}
          type="text"
          value={typed}
        />
        <div className="fb-panel-date__picks">
          {picks.map(({ date, key }) => (
            <button
              className="fb-panel-date__pick fb-slide-up-1"
              key={key}
              onClick={() => onPick(date)}
              type="button"
            >
              {t(`frogbot:panelDate_${key}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="fb-panel-date__calendar">{children}</div>
    </div>
  );
}

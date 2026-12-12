'use client';

import { getTranslation } from '@payloadcms/translations';
import { useConfig, useTranslation } from '@payloadcms/ui';
import type { ClientField, Column } from 'payload';

import { UserAvatar } from '../../../components/user-avatar.js';
import CheckmarkCircleIcon from '../../../icons/icons/CheckmarkCircleIcon.js';
import { getItemEnds, type TimelineDateOnly } from '../../../timeline/core.js';
import { FieldCell } from '../../fields/FieldCell/index.client.js';
import { useUserPicture } from '../../utilities/useUserPicture.js';
import { getPath } from '../cells.js';
import type { TimelineRow } from './TimelineView.client.js';

function isEmpty(value: unknown): boolean {
  return (
    value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)
  );
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * A bar's date range as a person reads it: `Mon, Dec 7 – Fri, Dec 11 · 5 days`, one date for a
 * one-day item, and the time of day for a timed value.
 */
export function formatBarDates({
  dateOnly,
  locale,
  row,
  timeZone,
}: {
  dateOnly: TimelineDateOnly;
  locale: string;
  row: Pick<TimelineRow, 'end' | 'start'> & { id: string };
  timeZone: string;
}): string {
  const ends = getItemEnds(row, timeZone, dateOnly);

  if (!ends) return '';

  const format = ({ date, timed, timeZone: zone }: typeof ends.first) =>
    new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      timeZone: zone,
      weekday: 'short',
      ...(timed ? { hour: 'numeric', minute: '2-digit' } : {}),
    }).format(date);

  const from = format(ends.first);
  const { days } = ends;

  if (!ends.last || (days === 1 && (dateOnly.start || dateOnly.end))) return from;

  return `${from} – ${format(ends.last)}\u00a0·\u00a0${days}\u00a0${days === 1 ? 'day' : 'days'}`;
}

/** One field's value as a board card shows it: a user as initials, the rest as in the list. */
export function BarField({
  collectionSlug,
  field,
  row,
  size = 20,
  value,
}: {
  collectionSlug: string;
  field: ClientField;
  row: TimelineRow;
  size?: number;
  value: unknown;
}) {
  const { config, getEntityConfig } = useConfig();
  const picture = useUserPicture();
  const userSlug = config.admin.user;

  if (
    field.type === 'relationship' &&
    field.relationTo === userSlug &&
    !field.hasMany &&
    value &&
    typeof value === 'object'
  ) {
    const user = value as Record<string, unknown>;
    const titleField = getEntityConfig({ collectionSlug: userSlug })?.admin?.useAsTitle || 'email';
    const name = text(user[titleField]);
    const email = text(user.email);
    const label = name ?? email ?? String(user.id ?? '');

    return (
      <span aria-label={label} className="collection-timeline__avatar" title={label}>
        <UserAvatar {...picture(user)} name={name} size={size} />
      </span>
    );
  }

  return (
    <FieldCell
      cellData={value}
      collectionSlug={collectionSlug}
      field={field}
      link={false}
      rowData={row}
      viewType="board"
    />
  );
}

/** The bar's hover card: full title, dates and day count, then the view's `defaultFields`. */
export function BarHoverCard({
  collectionSlug,
  columns,
  dates,
  done,
  hint,
  row,
  title,
}: {
  collectionSlug: string;
  /** What a click and a drag do, such as `Click to open · Drag to move`. */
  hint: string;
  columns: Column[];
  dates: string;
  done: boolean;
  row: TimelineRow;
  title: string;
}) {
  const { i18n } = useTranslation();
  const facts = columns.filter(({ accessor }) => !isEmpty(getPath(row, accessor)));

  return (
    <div className="collection-timeline__card">
      <div className="collection-timeline__card-title">
        {done ? <CheckmarkCircleIcon className="fb-record__done-icon" size={14} /> : null}
        <span>{title}</span>
      </div>
      {dates ? <div className="collection-timeline__card-dates">{dates}</div> : null}
      {facts.length ? (
        <dl className="collection-timeline__card-fields">
          {facts.map(({ accessor, field }) => (
            <div className="collection-timeline__card-field" key={accessor}>
              <dt>
                {getTranslation(('label' in field ? field.label : undefined) || accessor, i18n)}
              </dt>
              <dd>
                <FieldCell
                  cellData={getPath(row, accessor)}
                  collectionSlug={collectionSlug}
                  field={field}
                  link={false}
                  rowData={row}
                  viewType="list"
                />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="collection-timeline__card-hint">{hint}</div>
    </div>
  );
}

/** A bar's title, with a check when the record is done. */
export function TimelineBarBody({ done, title }: { done: boolean; title: string }) {
  return (
    <span className="collection-timeline__title">
      {done ? <CheckmarkCircleIcon className="fb-record__done-icon" size={14} /> : null}
      <span className="collection-timeline__title-text" data-record-title="">
        {title}
      </span>
    </span>
  );
}

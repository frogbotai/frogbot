'use client';

import './RecordCard.css';

import { getTranslation } from '@payloadcms/translations';
import { DocumentIcon, useTranslation } from '@payloadcms/ui';
import type { Column } from 'payload';

import { FieldCell } from '../../fields/FieldCell/index.client.js';
import { getPath } from '../cells.js';
import { AssigneeAvatars, readUsers } from './blocks/AssigneeAvatars.client.js';
import { useCardContext } from './blocks/CardContext.client.js';
import { CardField } from './blocks/CardField.client.js';
import { CardMeta } from './blocks/CardMeta.client.js';
import { DueDate } from './blocks/DueDate.client.js';
import { RecordTitle } from './blocks/RecordTitle.client.js';
import { type CardThumbnail, getCardThumbnailURL } from './thumbnail.js';

/** A document as a card view holds it. */
export type CardRow = Record<string, unknown> & { id: number | string };

export type RecordCardProps<TRow extends CardRow = CardRow> = {
  cardColumns: Column[];
  /**
   * `always` keeps the image area, with the collection's icon when there is no image, so a grid
   * stays aligned. `when-set` draws it only for an image, so a board card stays compact.
   */
  imageArea: 'always' | 'when-set';
  row: TRow;
  thumbnail: CardThumbnail;
  viewType: 'board' | 'gallery';
};

function isEmpty(value: unknown): boolean {
  return (
    value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)
  );
}

/** The card's image, when the view shows one. */
export function CardImage({
  imageArea,
  row,
  thumbnail,
}: Pick<RecordCardProps, 'imageArea' | 'row' | 'thumbnail'>) {
  const { placeholderIcon } = useCardContext();
  const src = getCardThumbnailURL(row, thumbnail);

  if (thumbnail === false || (!src && imageArea !== 'always')) return null;

  return (
    <div
      className={`fb-card__image${thumbnail && thumbnail.fit === 'contain' ? ' fb-card__image--contain' : ''}`}
    >
      {src ? <img alt="" src={src} /> : (placeholderIcon ?? <DocumentIcon />)}
    </div>
  );
}

/**
 * The built-in board card's facts, built from the card blocks: people first, then the due date
 * (a range with the start date), then the rest, on one line. The field the board groups by, and
 * empty values, are left out. A start date with no due date shows as a plain fact.
 */
export function BoardCardMeta({ cardColumns, row }: { cardColumns: Column[]; row: CardRow }) {
  const { collectionConfig, dates, groupBy, userSlug } = useCardContext();
  const hasDue = dates.due !== undefined && !isEmpty(getPath(row, dates.due));
  const facts = cardColumns.filter(
    ({ accessor }) =>
      accessor !== groupBy &&
      !(hasDue && accessor === dates.start) &&
      accessor !== collectionConfig.admin?.useAsTitle &&
      !isEmpty(getPath(row, accessor)),
  );

  const people = facts.filter(
    ({ accessor, field }) =>
      field.type === 'relationship' &&
      field.relationTo === userSlug &&
      readUsers(getPath(row, accessor)).length > 0,
  );

  const due = facts.find(({ accessor }) => accessor === dates.due);
  const rest = facts.filter((column) => !people.includes(column) && column !== due);

  if (!people.length && !due && !rest.length) return null;

  return (
    <CardMeta>
      {people.map(({ accessor }) => (
        <AssigneeAvatars field={accessor} key={accessor} row={row} />
      ))}
      {due ? (
        <DueDate field={due.accessor} key={due.accessor} row={row} start={dates.start} />
      ) : null}
      {rest.map(({ accessor }) => (
        <CardField field={accessor} key={accessor} row={row} />
      ))}
    </CardMeta>
  );
}

/**
 * The body every card view draws: image, done check, title and the chosen fields. Board and gallery
 * wrap it in their own card, which handles dragging, the panel and selection, inside a
 * `CardProvider`.
 */
export function RecordCard<TRow extends CardRow>({
  cardColumns,
  imageArea,
  row,
  thumbnail,
  viewType,
}: RecordCardProps<TRow>) {
  const { collectionSlug } = useCardContext();
  const { i18n } = useTranslation();

  return (
    <>
      <CardImage imageArea={imageArea} row={row} thumbnail={thumbnail} />
      <RecordTitle row={row} />
      {viewType === 'board' ? (
        <BoardCardMeta cardColumns={cardColumns} row={row} />
      ) : (
        cardColumns.map(({ accessor, field }) => (
          <div className="fb-card__field" key={accessor}>
            <span className="fb-card__field-label">
              {getTranslation(('label' in field ? field.label : undefined) || accessor, i18n)}
            </span>
            <div className="fb-card__field-value">
              <FieldCell
                cellData={getPath(row, accessor)}
                collectionSlug={collectionSlug}
                field={field}
                link={false}
                rowData={row}
                viewType={viewType}
              />
            </div>
          </div>
        ))
      )}
    </>
  );
}

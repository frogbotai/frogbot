'use client';

import { getTranslation } from '@payloadcms/translations';
import { useTranslation } from '@payloadcms/ui';

import { FieldCell } from '../../../fields/FieldCell/index.client.js';
import { getPath } from '../../cells.js';
import { resolveFieldAtPath } from '../../fieldPath.js';
import type { CardRow } from '../RecordCard.js';
import { useCardContext } from './CardContext.client.js';

function isEmpty(value: unknown): boolean {
  return (
    value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)
  );
}

/**
 * One field's value as the list's cells write it: option fields as colored pills, dates in the
 * shared short form, money, ratings and the rest through their kind. `label` adds the field's label
 * before it ("Stage  Proposal"). Nothing for an empty value.
 */
export function CardField({
  field: path,
  label = false,
  row,
}: {
  /** The field's dot path, such as `amount` or `deal.stage`. */
  field: string;
  label?: boolean;
  row: CardRow;
}) {
  const { collectionConfig, collectionSlug } = useCardContext();
  const { i18n } = useTranslation();
  const field = resolveFieldAtPath(collectionConfig.fields, path)?.field;
  const value = getPath(row, path);

  if (!field || isEmpty(value)) return null;

  const cell = (
    <FieldCell
      cellData={value}
      collectionSlug={collectionSlug}
      field={field}
      link={false}
      rowData={row}
      viewType="board"
    />
  );

  return (
    <span className="fb-card__fact" data-field={path}>
      {label ? (
        <span className="fb-card__fact-label">
          {getTranslation(('label' in field ? field.label : undefined) || path, i18n)}
        </span>
      ) : null}
      {cell}
    </span>
  );
}

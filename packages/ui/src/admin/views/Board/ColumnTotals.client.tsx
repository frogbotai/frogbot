'use client';

import { getTranslation } from '@payloadcms/translations';
import { useTranslation } from '@payloadcms/ui';
import type { SummaryOperation } from 'frogbot';
import { createContext, useContext, useEffect } from 'react';

import type { BoardColumnInfo } from '../../../board/ColumnHeader.js';
import { Tooltip } from '../../../components/tooltip.js';
import { useRecordDateContext } from '../../fields/ViewerTime/index.client.js';
import { useCardContext } from '../cards/blocks/CardContext.client.js';
import { resolveFieldAtPath } from '../fieldPath.js';
import { formatSummary, getSummaryLabel } from '../List/summary/summary.js';
import { totalKey } from './useBoardTotals.js';

/** The totals the board's one aggregate request returns, and how `ColumnTotal`s join it. */
export type ColumnTotalsValue = {
  /** Adds a total for a field to the board's aggregate request; returns the undo. */
  register: (field: string, op: SummaryOperation) => () => void;
  /** Each column's totals by column key, then by `totalKey` (`amount:sum`), once loaded. */
  values: Record<string, Record<string, number | null | undefined>> | undefined;
};

const ColumnTotalsContext = createContext<ColumnTotalsValue | undefined>(undefined);

export const ColumnTotalsProvider = ColumnTotalsContext.Provider;

/**
 * One total for a column, such as the sum of `amount`: "· $12,400", with "Sum of Amount" on
 * hover. Put it in a `DefaultColumnHeader`. The board asks for every column's totals in its one
 * aggregate request, and moves update counts and sums right away.
 */
export function ColumnTotal({
  column,
  field: path,
  op,
}: {
  column: Pick<BoardColumnInfo, 'key'>;
  /** A number or date field's dot path. */
  field: string;
  op: SummaryOperation;
}) {
  const totals = useContext(ColumnTotalsContext);
  const { collectionConfig } = useCardContext();
  const { i18n } = useTranslation();
  const dates = useRecordDateContext();
  const register = totals?.register;

  useEffect(() => register?.(path, op), [register, path, op]);

  const field = resolveFieldAtPath(collectionConfig.fields, path)?.field;
  const kind = field?.type === 'date' ? 'date' : field?.type === 'number' ? 'number' : 'other';
  const text = formatSummary({
    dates,
    field,
    i18n,
    kind,
    operation: op,
    value:
      totals?.values?.[column.key]?.[totalKey({ field: path, op })] ??
      (op === 'count' || op === 'sum' ? 0 : null),
  });

  if (!text) return null;

  const label = getTranslation((field && 'label' in field ? field.label : undefined) || path, i18n);

  return (
    <Tooltip label={`${getSummaryLabel(op, kind)} of ${typeof label === 'string' ? label : path}`}>
      <span className="frog-board__column-total">· {text}</span>
    </Tooltip>
  );
}

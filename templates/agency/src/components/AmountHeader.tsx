'use client';

import {
  type BoardColumnHeaderProps,
  ColumnTotal,
  DefaultColumnHeader,
} from '@frogbotai/ui/admin';

/** A deals column header with the column's pipeline value: "Proposal 3 · $48,000". */
export function AmountHeader({ column, count }: BoardColumnHeaderProps) {
  return (
    <DefaultColumnHeader
      column={column}
      count={count}
      noun={{ singular: 'deal', plural: 'deals' }}
    >
      <ColumnTotal column={column} field="amount" op="sum" />
    </DefaultColumnHeader>
  );
}

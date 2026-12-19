'use client';

import {
  type BoardColumnHeaderProps,
  ColumnTotal,
  DefaultColumnHeader,
} from '@frogbotai/ui/admin';

/** An invoices column header with what the column bills: "Sent 4 · $21,300". */
export function InvoiceTotalHeader({ column, count }: BoardColumnHeaderProps) {
  return (
    <DefaultColumnHeader
      column={column}
      count={count}
      noun={{ singular: 'invoice', plural: 'invoices' }}
    >
      <ColumnTotal column={column} field="total" op="sum" />
    </DefaultColumnHeader>
  );
}

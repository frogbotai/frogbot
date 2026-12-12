'use client';

import {
  type BoardColumnHeaderProps,
  ColumnTotal,
  DefaultColumnHeader,
} from '@frogbotai/ui/admin';

/** A deals board column header: the stage and its count, then the sum of its amounts. */
export function PipelineHeader({ column, count }: BoardColumnHeaderProps) {
  return (
    <DefaultColumnHeader column={column} count={count}>
      <ColumnTotal column={column} field="amount" op="sum" />
    </DefaultColumnHeader>
  );
}

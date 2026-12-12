'use client';

import {
  AssigneeAvatars,
  type BoardCardProps,
  CardField,
  CardMeta,
  DueDate,
  RecordTitle,
} from '@frogbotai/ui/admin';

/**
 * A deal on the board: the client above the deal's name, the amount on a line of its own so a
 * column reads as money, then the chance of winning, the close date and the owner.
 */
export function DealCard({ row }: BoardCardProps) {
  return (
    <>
      <div className="agency-deal__client">
        <CardField field="client" row={row} />
      </div>
      <RecordTitle row={row} />
      <div className="agency-deal__amount">
        <CardField field="amount" row={row} />
      </div>
      <CardMeta>
        <CardField field="probability" row={row} />
        <DueDate field="closeDate" row={row} />
        <AssigneeAvatars field="owner" row={row} />
      </CardMeta>
    </>
  );
}

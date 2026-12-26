'use client';

import { useConfig, useTranslation } from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';
import type { ClientCollectionConfig, Column } from 'payload';
import type { ReactNode } from 'react';

import { BoardCard } from '../../../board/BoardCard.js';
import { type CardRow, RecordCard } from '../cards/RecordCard.js';
import type { CardThumbnail } from '../cards/thumbnail.js';
import { toggleRecord } from '../panel/panelNavigation.js';
import { useRecordPanel } from '../panel/recordPanelContext.client.js';
import { getUseAsDone, isRecordDone, recordClassName } from '../records/state.js';

/** A document as the board holds it. */
export type BoardRow = CardRow;

/**
 * A board card: the shared card body, or the view's own `Card` as `children`, in a draggable card
 * that opens the record panel. A card with no image has no image area, so it stays compact.
 */
export function BoardDocumentCard({
  cardColumns,
  children,
  collectionConfig,
  columnLabel,
  disabled,
  edge,
  row,
  thumbnail,
}: {
  cardColumns: Column[];
  /** The view's `Card`, drawn in place of the built-in body. */
  children?: ReactNode;
  collectionConfig: ClientCollectionConfig;
  /** The card's column, for its accessible name: "Write the pricing FAQ, To do". */
  columnLabel: string;
  disabled: boolean;
  /** The color of the card's left edge, from the board's `color` field. */
  edge?: string;
  row: BoardRow;
  thumbnail: CardThumbnail;
}) {
  const panel = useRecordPanel();
  const { i18n } = useTranslation();
  const { config } = useConfig();
  const selected = panel.openId === String(row.id);
  const done = isRecordDone(row, getUseAsDone(collectionConfig));
  const title = formatDocTitle({
    collectionConfig,
    data: row,
    dateFormat: config.admin.dateFormat,
    i18n,
  });

  return (
    <BoardCard
      className={recordClassName({ done, selected })}
      disabled={disabled}
      edge={edge}
      id={String(row.id)}
      current={selected}
      label={`${title}, ${columnLabel}`}
      onClick={(event) => toggleRecord(panel, row.id, event?.nativeEvent)}
    >
      {children ?? (
        <RecordCard
          cardColumns={cardColumns}
          imageArea="when-set"
          row={row}
          thumbnail={thumbnail}
          viewType="board"
        />
      )}
    </BoardCard>
  );
}

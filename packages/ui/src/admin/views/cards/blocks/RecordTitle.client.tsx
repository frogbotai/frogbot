'use client';

import { useConfig, useTranslation } from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';
import { useRef, useState } from 'react';

import { Tooltip } from '../../../../components/tooltip.js';
import { DoneCheck } from '../../records/DoneCheck.client.js';
import type { CardRow } from '../RecordCard.js';
import { useCardContext } from './CardContext.client.js';

/**
 * A card's done check (when the collection has `useAsDone`) and its `useAsTitle` value, clamped to
 * three lines. The full title shows on hover when it is cut.
 */
export function RecordTitle({ row }: { row: CardRow }) {
  const { canToggleDone, collectionConfig, isDone, toggleDone, useAsDone } = useCardContext();
  const { i18n } = useTranslation();
  const {
    config: {
      admin: { dateFormat },
    },
  } = useConfig();

  const title = formatDocTitle({ collectionConfig, data: row, dateFormat, i18n });
  const element = useRef<HTMLDivElement>(null);
  const [clamped, setClamped] = useState(false);
  const measure = () => {
    const node = element.current;

    if (node) setClamped(node.scrollHeight > node.clientHeight + 1);
  };

  return (
    <div className="fb-card__heading">
      {useAsDone ? (
        <DoneCheck
          disabled={!canToggleDone}
          done={isDone(row)}
          onToggle={(next) => void toggleDone(row, next)}
        />
      ) : null}
      <Tooltip disabled={!clamped} label={title}>
        <div className="fb-card__title" data-record-title="" onPointerEnter={measure} ref={element}>
          {title}
        </div>
      </Tooltip>
    </div>
  );
}

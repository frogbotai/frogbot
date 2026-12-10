'use client';

import { useListQuery } from '@payloadcms/ui';
import { type RefObject, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { Skeleton } from '../../../components/skeleton.js';
import { useContainerTable, useTableSlot } from './tableSlot.js';

const baseClass = 'fb-list-more';

/**
 * "Load 50 more · 70 left" at the end of a group's rows. It raises the group's `limit` in
 * Payload's `queryByGroup` URL param, so the server renders the group with more rows: the rows
 * already shown keep their place, and a refresh or a cell save keeps what was loaded. Three
 * skeleton rows stand in while the next rows load.
 */
export function GroupLoadMore({
  containerRef,
  groupKey,
  shown,
  step,
  total,
}: {
  containerRef: RefObject<HTMLElement | null>;
  groupKey: string;
  /** Rows the group shows now. */
  shown: number;
  step: number;
  /** Rows in the group. */
  total: number;
}) {
  const { refineListData } = useListQuery();
  const table = useContainerTable(containerRef);
  const slot = useTableSlot(table, 'more', baseClass);
  const [loading, setLoading] = useState(false);
  const left = Math.max(0, total - shown);
  const columns = table?.tHead?.rows[0]?.cells.length ?? 1;

  useEffect(() => {
    setLoading(false);
  }, [shown]);

  if (!slot || left === 0) return null;

  const load = async () => {
    setLoading(true);

    try {
      await refineListData({ queryByGroup: { [groupKey]: { limit: shown + step } } });
    } catch {
      setLoading(false);
    }
  };

  return createPortal(
    loading ? (
      Array.from({ length: 3 }, (_, index) => (
        <tr aria-hidden className={`${baseClass}__skeleton`} key={index}>
          <td colSpan={columns}>
            <Skeleton className={`${baseClass}__bar`} />
          </td>
        </tr>
      ))
    ) : (
      <tr className={`${baseClass}__row`}>
        <td colSpan={columns}>
          <button
            className={`${baseClass}__button fb-slide-right-1`}
            onClick={() => void load()}
            type="button"
          >
            Load {Math.min(step, left)} more · {left} left
          </button>
        </td>
      </tr>
    ),
    slot,
  );
}

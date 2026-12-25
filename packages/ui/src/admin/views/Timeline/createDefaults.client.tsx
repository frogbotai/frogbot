'use client';

import { useMemo } from 'react';

import PlusSignIcon from '../../../icons/icons/PlusSignIcon.js';
import {
  getTimelineRange,
  type TimelineDateOnly,
  type TimelineMode,
} from '../../../timeline/core.js';
import { createTimelineRange, newRecordDay } from '../../../timeline/create.js';
import { mergePaths, setPath } from '../cells.js';
import { useCreateDefaults } from '../controls/createDefaults.client.js';

/**
 * What the timeline's New fills in: one day, today when it's in view and the middle day shown
 * otherwise, so the record lands on the timeline (DR-170). Also sets it for the frame's New.
 */
export function useTimelineCreateDefaults({
  canCreate,
  compact,
  date,
  dateOnly,
  end,
  mode,
  start,
  timeZone,
}: {
  canCreate: boolean;
  compact: boolean;
  date: string;
  dateOnly: TimelineDateOnly;
  end?: string;
  mode: TimelineMode;
  start: string;
  timeZone?: null | string;
}): (() => Record<string, unknown>) | undefined {
  const { end: endOnly, start: startOnly } = dateOnly;
  const defaults = useMemo(
    () =>
      canCreate && timeZone
        ? () => {
            const range = getTimelineRange({ compact, date, mode, timeZone });
            const day = newRecordDay(range);
            const value = createTimelineRange({ first: day, last: day }, range, {
              end: endOnly,
              start: startOnly,
            });

            return mergePaths(
              setPath(start, value.start),
              ...(end ? [setPath(end, value.end)] : []),
            );
          }
        : undefined,
    [canCreate, compact, date, end, endOnly, mode, start, startOnly, timeZone],
  );

  useCreateDefaults(defaults);

  return defaults;
}

/** An empty timeline's one light row under its header: `No tasks yet · New` (DR-170). */
export function TimelineEmptyRow({ onNew, plural }: { onNew?: () => void; plural: string }) {
  return (
    <>
      <span>{`No ${plural.toLowerCase()} yet`}</span>
      {onNew ? (
        <>
          <span aria-hidden="true">·</span>
          <button className="fb-slide-up-1" onClick={onNew} type="button">
            <PlusSignIcon aria-hidden size={14} />
            New
          </button>
        </>
      ) : null}
    </>
  );
}

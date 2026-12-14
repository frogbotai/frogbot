'use client';

import type { TimelineDateOnly, TimelineRange } from '../../../timeline/core.js';
import { createTimelineRange } from '../../../timeline/create.js';
import { mergePaths, setPath } from '../cells.js';
import { useCreateDefaults } from '../controls/createDefaults.client.js';

/**
 * Gives the frame's create buttons the middle day of the shown range, so a record made with New
 * lands on the timeline even when it has no tracks to click.
 */
export function useTimelineCreateDefaults({
  canCreate,
  dateOnly,
  end,
  shown,
  start,
}: {
  canCreate: boolean;
  dateOnly: TimelineDateOnly;
  end?: string;
  shown?: TimelineRange;
  start: string;
}): void {
  useCreateDefaults(
    canCreate && shown
      ? () => {
          const middle = Math.floor(shown.days.length / 2);
          const range = createTimelineRange({ first: middle, last: middle }, shown, dateOnly);

          return mergePaths(setPath(start, range.start), ...(end ? [setPath(end, range.end)] : []));
        }
      : undefined,
  );
}

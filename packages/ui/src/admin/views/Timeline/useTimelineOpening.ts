'use client';

import { useSearchParams } from '@payloadcms/ui';

import { useIsMobile } from '../../../hooks/use-mobile.js';
import type { TimelineMode } from '../../../timeline/core.js';
import { refitTimelineDate } from '../../../timeline/fit.js';

/**
 * The mode and first visible day the timeline shows. A phone opens at day unless the URL names a
 * mode, and a date the server fitted for another mode is re-centred on the same work (314).
 */
export function useTimelineOpening({
  chosenMode,
  dateFitted,
  modes,
  openDate,
}: {
  chosenMode: TimelineMode;
  dateFitted?: boolean;
  modes: TimelineMode[];
  openDate: string;
}) {
  const searchParams = useSearchParams();
  const phone = useIsMobile();
  const mode: TimelineMode =
    phone && !searchParams.has('mode') && modes.includes('day') ? 'day' : chosenMode;

  const date =
    dateFitted && mode !== chosenMode
      ? refitTimelineDate({ compact: true, date: openDate, fitted: chosenMode, mode })
      : openDate;

  return { date, mode, phone };
}

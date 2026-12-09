import type { PayloadRequest, SelectType, Where } from 'payload';

import { type TimelineDateOnly, type TimelineMode } from '../../../timeline/core.js';
import { FIT_LIMIT, fitRange } from '../../../timeline/fit.js';
import { getPath, mergePaths, setPath } from '../cells.js';

/** What the server fits on open: the mode, the first visible day, both, or neither. */
export type TimelineFitPlan = { date: boolean; mode: boolean };

/**
 * Which parts of the opening view the fit decides. A mode from the URL or the person's last visit
 * wins, and so does a configured `defaultMode` other than `'auto'`; a date from the URL or the last
 * visit wins over the fitted day.
 */
export function planTimelineFit({
  defaultMode,
  modes,
  preferenceDate,
  preferenceMode,
  queryDate,
  queryMode,
}: {
  defaultMode: 'auto' | TimelineMode;
  modes: TimelineMode[];
  preferenceDate?: string;
  preferenceMode?: string;
  queryDate?: string;
  queryMode?: string;
}): TimelineFitPlan {
  const chosen = [queryMode, preferenceMode].some((mode) => modes.includes(mode as TimelineMode));

  return {
    date: !queryDate && !preferenceDate,
    mode: defaultMode === 'auto' && !chosen,
  };
}

/**
 * The REST or Local API find for the next five records that end today or later (or start today or
 * later, without an end), sorted by start, with only their dates and the view's filter.
 */
export function getUpcomingQuery({
  end,
  filter,
  start,
  today,
}: {
  end?: string;
  /** The view's fixed filter. */
  filter?: Record<string, unknown>;
  start: string;
  /** Today as a `yyyy-MM-dd` key. */
  today: string;
}) {
  const from = `${today}T00:00:00.000Z`;
  const upcoming: Where = end
    ? {
        or: [
          { [end]: { greater_than_equal: from } },
          { and: [{ [end]: { exists: false } }, { [start]: { greater_than_equal: from } }] },
        ],
      }
    : { [start]: { greater_than_equal: from } };

  return {
    depth: 0,
    limit: FIT_LIMIT,
    select: mergePaths(setPath(start, true), end ? setPath(end, true) : {}) as SelectType,
    sort: start,
    where: { and: filter ? [filter as Where, upcoming] : [upcoming] },
  };
}

/** Reads a found document's dates as the fit takes them. */
export function toFitItem(doc: Record<string, unknown>, start: string, end?: string) {
  const read = (path: string | undefined) => {
    const value = path ? getPath(doc, path) : undefined;

    return typeof value === 'string' && value ? value : undefined;
  };

  return { end: read(end), id: String(doc.id), start: read(start) };
}

/**
 * Where a timeline opens when its fit query is rejected, such as for a date field the person can't
 * read: the given mode or week, about 200px before today, as with nothing upcoming.
 */
export function fitTimelineFallback({
  mode,
  modes,
  today = new Date().toISOString().slice(0, 10),
}: {
  mode?: TimelineMode;
  modes: TimelineMode[];
  today?: string;
}) {
  return fitRange({ items: [], mode, modes, today });
}

/**
 * The opening mode and first visible day for a timeline set to fit: it reads the next five
 * upcoming records the person can see and fits them in UTC days, which the lead-in absorbs.
 */
export async function fitTimeline({
  collectionSlug,
  dateOnly,
  end,
  filter,
  mode,
  modes,
  req,
  start,
  today = new Date().toISOString().slice(0, 10),
}: {
  collectionSlug: string;
  dateOnly: TimelineDateOnly;
  end?: string;
  filter?: Record<string, unknown>;
  /** A mode already chosen: only the first visible day is fitted. */
  mode?: TimelineMode;
  modes: TimelineMode[];
  req: PayloadRequest;
  start: string;
  today?: string;
}): Promise<{ date: string; mode: TimelineMode }> {
  const query = getUpcomingQuery({ end, filter, start, today });
  const { docs } = await req.payload.find({
    ...query,
    collection: collectionSlug,
    overrideAccess: false,
    req,
  });

  return fitRange({
    dateOnly,
    items: docs.map((doc) => toFitItem(doc as Record<string, unknown>, start, end)),
    mode,
    modes,
    today,
  });
}

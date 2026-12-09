import { CHIP_METRICS, minChipMinutes } from './chipMetrics.js';

/** A timed event in one day column, in minutes since that day's midnight, clipped to the day. */
export type TimedItem = { end: number; id: string; start: number };

/**
 * Where a chip sits, as fractions of the column's usable width (the column less its create gap).
 * `depth` counts cascade levels: a chip at depth 1 is inset over a chip in its own column.
 */
export type TimedBox = { depth: number; layer: number; left: number; width: number };

/** One "+N" chip standing in for a run of hidden events that overlap each other. */
export type TimedMore = {
  end: number;
  ids: string[];
  left: number;
  start: number;
  width: number;
};

export type TimedLayout = {
  /** The shown chips. Hidden events have no box: each is in one `more` run. */
  boxes: Map<string, TimedBox>;
  more: TimedMore[];
};

export type TimedLayoutOptions = {
  /** The column's usable width in px, after the create gap. */
  columnPx: number;
  hourPx: number;
  /** Ids never folded into a "+N": the open record and the chip being resized. */
  pinned?: string[];
};

type Slot = { depth: number; item: TimedItem };

const MIN_COLUMN_PX = 56;
const MIN_CASCADE_PX = 56;
const INSET = 0.08;
const MIN_CASCADE_SHARE = 0.7;
const STRIP_PX = 30;
const TITLE_BLOCK_PX = 20;
const TITLE_AND_TIME_BLOCK_PX = 36;
const TIME_LINE_MIN_PX = 40;

/** Start, then longer first, then id, so twins never swap between renders. */
export function compareTimed(a: TimedItem, b: TimedItem): number {
  return (
    a.start - b.start ||
    b.end - b.start - (a.end - a.start) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

function clusterItems(sorted: TimedItem[], collide: (a: TimedItem, b: TimedItem) => boolean) {
  const clusters: TimedItem[][] = [];

  for (const item of sorted) {
    const hits = clusters.filter((cluster) => cluster.some((member) => collide(member, item)));
    const merged = hits.flat().concat(item);

    for (const hit of hits) clusters.splice(clusters.indexOf(hit), 1);

    clusters.push(merged);
  }

  return clusters.map((cluster) => cluster.sort(compareTimed));
}

/**
 * Lays out the timed events of one day column so every shown title stays readable. Own code,
 * written from the saas-views `tiling/VERDICT.md` "Recommended" rule (owner-approved 2026-12-07)
 * and upgrades 104 and 132, which restate logic-specs §1:
 *
 * - Events collide at their drawn size, in transitive clusters.
 * - Each takes the first free column, then widens right through free columns.
 * - An event cascades over a column only below the text block of every chip it overlaps there,
 *   keeping at least 70% and 56 px of the final column width; each level insets 8%.
 * - When columns would be narrower than 56 px, the cluster shows as many as fit beside a 30 px
 *   strip and folds the rest into one "+N" per run of overlapping hidden events.
 */
export function layoutTimed(
  items: TimedItem[],
  { columnPx, hourPx, pinned = [] }: TimedLayoutOptions,
): TimedLayout {
  const minMinutes = minChipMinutes(hourPx);
  const drawnEnd = (item: TimedItem) => Math.max(item.end, item.start + minMinutes);
  const collide = (a: TimedItem, b: TimedItem) => a.start < drawnEnd(b) && b.start < drawnEnd(a);
  const heightPx = (item: TimedItem) =>
    Math.max(((item.end - item.start) / 60) * hourPx, CHIP_METRICS.minHeight);

  const textMinutes = (item: TimedItem) =>
    ((heightPx(item) >= TIME_LINE_MIN_PX ? TITLE_AND_TIME_BLOCK_PX : TITLE_BLOCK_PX) / hourPx) * 60;

  const foldedCount = Math.max(1, Math.floor((columnPx - STRIP_PX) / MIN_COLUMN_PX));
  const unitFor = (count: number) => {
    if (columnPx / count >= MIN_COLUMN_PX || foldedCount >= count) return columnPx / count;

    return (columnPx - STRIP_PX) / foldedCount;
  };

  const boxes = new Map<string, TimedBox>();
  const more: TimedMore[] = [];

  for (const cluster of clusterItems([...items].sort(compareTimed), collide)) {
    const place = (unitPx: number) => {
      const columns: Slot[][] = [];

      for (const item of cluster) {
        const target = columns.find((column) => {
          const hits = column.filter((slot) => collide(slot.item, item));

          if (!hits.length) return true;

          if (!hits.every((slot) => item.start >= slot.item.start + textMinutes(slot.item))) {
            return false;
          }

          const share = 1 - (1 + Math.max(...hits.map((slot) => slot.depth))) * INSET;

          return share >= MIN_CASCADE_SHARE && share * unitPx >= MIN_CASCADE_PX;
        });

        const depth = target
          ? Math.max(
              0,
              ...target.filter((slot) => collide(slot.item, item)).map((slot) => slot.depth + 1),
            )
          : 0;

        if (target) target.push({ depth, item });
        else columns.push([{ depth, item }]);
      }

      return columns;
    };

    const candidates = [...new Set(cluster.map((_, index) => unitFor(index + 1)))]
      .sort((a, b) => b - a)
      .concat(0);

    let columns: Slot[][] = [];

    for (const unitPx of candidates) {
      columns = place(unitPx);

      if (unitFor(columns.length) >= unitPx - 0.01) break;
    }

    const folded = columnPx / columns.length < MIN_COLUMN_PX && foldedCount < columns.length;
    const shown = folded ? foldedCount : columns.length;
    const visiblePx = folded ? columnPx - STRIP_PX : columnPx;
    const unitPx = visiblePx / shown;

    if (folded) pinned.forEach((id) => keepPinned(columns, shown, id, pinned, collide));

    const hidden = columns.slice(shown).flatMap((column) => column.map((slot) => slot.item));

    columns.slice(0, shown).forEach((column, index) => {
      for (const { depth, item } of column) {
        let last = index;

        while (last + 1 < shown && !columns[last + 1].some((slot) => collide(slot.item, item))) {
          last++;
        }

        const inset = depth * INSET * unitPx;
        const strip =
          folded && last === shown - 1 && !hidden.some((other) => collide(other, item))
            ? STRIP_PX
            : 0;

        boxes.set(item.id, {
          depth,
          layer: 1 + depth + index,
          left: (index * unitPx + inset) / columnPx,
          width: ((last - index + 1) * unitPx - inset + strip) / columnPx,
        });
      }
    });

    let run: TimedMore | null = null;

    for (const item of [...hidden].sort(compareTimed)) {
      if (run && item.start < run.end) {
        run.ids.push(item.id);
        run.end = Math.max(run.end, drawnEnd(item));
      } else {
        run = {
          end: drawnEnd(item),
          ids: [item.id],
          left: visiblePx / columnPx,
          start: item.start,
          width: STRIP_PX / columnPx,
        };

        more.push(run);
      }
    }
  }

  return { boxes, more };
}

function keepPinned(
  columns: Slot[][],
  shown: number,
  id: string,
  pinned: string[],
  collide: (a: TimedItem, b: TimedItem) => boolean,
) {
  const from = columns.findIndex(
    (column, index) => index >= shown && column.some((slot) => slot.item.id === id),
  );

  if (from === -1) return;

  const kept = columns[from].find((slot) => slot.item.id === id)!.item;
  const displacedIn = (column: Slot[]) => column.filter((slot) => collide(slot.item, kept));
  let to = shown - 1;

  while (to >= 0 && displacedIn(columns[to]).some((slot) => pinned.includes(slot.item.id))) to--;

  if (to === -1) return;

  const displaced = displacedIn(columns[to]);

  columns[from] = columns[from].filter((slot) => slot.item !== kept).concat(displaced);

  columns[to] = columns[to]
    .filter((slot) => !displaced.includes(slot))
    .concat({ depth: 0, item: kept });
}

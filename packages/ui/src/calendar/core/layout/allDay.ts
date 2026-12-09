/** An all-day row or month item, on inclusive day indexes of its real dates. */
export type DayItem = { first: number; id: string; last: number };

/** One drawn run of an item in a week row, in columns of that row. */
export type WeekBar = {
  /** The item goes on before this run: square corners and a notch, title at the left edge. */
  clippedLeft: boolean;
  clippedRight: boolean;
  id: string;
  row: number;
  span: number;
  startCol: number;
};

/** A day's "+N": exactly the items on that day that aren't drawn on it. */
export type WeekMore = { col: number; ids: string[]; row: number };

export type WeekRowLayout = {
  bars: WeekBar[];
  more: WeekMore[];
  /** Rows the week row draws, "+N" row included. */
  rows: number;
};

/** Px between the tops of two rows, and the height of one bar. */
export const DAY_ROW_PITCH = 22;
export const DAY_BAR_HEIGHT = 20;

const MINUTES_PER_HOUR = 60;

/** Start day, then longer first, then id, so twins never swap between renders. */
export function compareDayItems(a: DayItem, b: DayItem): number {
  return (
    a.first - b.first ||
    b.last - b.first - (a.last - a.first) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

const overlaps = (a: DayItem, b: DayItem) => a.first <= b.last && b.first <= a.last;

/**
 * Packs items into rows once, on their real dates, so a bar keeps its row every week it appears
 * in and "next week" never reshuffles. Own code from the saas-views `allday/VERDICT.md`
 * recommended rule (owner-approved 2026-12-07) and upgrade 108, restating logic-specs §3: each
 * item takes the lowest row no overlapping item already holds; inclusive ends overlap.
 */
export function packRows(items: DayItem[]): Map<string, number> {
  const sorted = [...items].sort(compareDayItems);
  const rows = new Map<string, number>();

  for (const item of sorted) {
    const taken = new Set(
      sorted
        .filter((other) => rows.has(other.id) && overlaps(other, item))
        .map((other) => rows.get(other.id)),
    );

    let row = 0;

    while (taken.has(row)) row++;

    rows.set(item.id, row);
  }

  return rows;
}

/**
 * Lays out one week row (the all-day row, or a month week) from rows packed by `packRows`. Empty
 * rows close up per week. A day overflows when any of its items sits at or past `cap`: it then
 * draws rows below `cap − 1` and a "+N" in row `cap − 1`. A bar hidden on some days splits into
 * the runs where it shows. The selected item is never hidden: on a day it would be, it takes the
 * last shown row and the item there goes into the "+N". Upgrades 108, 109 and 110.
 */
export function layoutWeekRow(
  items: DayItem[],
  rows: Map<string, number>,
  {
    cap = Infinity,
    days = 7,
    selectedId,
    weekStart,
  }: { cap?: number; days?: number; selectedId?: string | null; weekStart: number },
): WeekRowLayout {
  const weekEnd = weekStart + days - 1;
  const here = items
    .filter((item) => item.first <= weekEnd && weekStart <= item.last)
    .sort(compareDayItems);

  const used = [...new Set(here.map((item) => rows.get(item.id) ?? 0))].sort((a, b) => a - b);
  const rank = new Map(used.map((row, index) => [row, index]));
  const rowOf = (item: DayItem) => rank.get(rows.get(item.id) ?? 0) ?? 0;
  const placed = new Map<string, Map<number, number>>();
  const more: WeekMore[] = [];
  let drawn = 0;

  for (let col = 0; col < days; col++) {
    const day = weekStart + col;
    const onDay = here.filter((item) => item.first <= day && day <= item.last);
    const overflowing = onDay.some((item) => rowOf(item) >= cap);
    const limit = overflowing ? cap - 1 : cap;
    const shown = new Map(
      onDay.filter((item) => rowOf(item) < limit).map((item) => [item.id, rowOf(item)]),
    );

    const selected = onDay.find((item) => item.id === selectedId);

    if (selected && !shown.has(selected.id) && limit > 0) {
      for (const [id, row] of shown) if (row === limit - 1) shown.delete(id);

      shown.set(selected.id, limit - 1);
    }

    for (const [id, row] of shown) {
      const cols = placed.get(id) ?? new Map<number, number>();

      cols.set(col, row);
      placed.set(id, cols);
      drawn = Math.max(drawn, row + 1);
    }

    if (overflowing) {
      more.push({
        col,
        ids: onDay.filter((item) => !shown.has(item.id)).map((item) => item.id),
        row: cap - 1,
      });

      drawn = Math.max(drawn, cap);
    }
  }

  const bars: WeekBar[] = [];

  for (const item of here) {
    const cols = [...(placed.get(item.id) ?? new Map<number, number>())].sort(([a], [b]) => a - b);

    for (let index = 0; index < cols.length;) {
      const [startCol, row] = cols[index];
      let end = index;

      while (
        end + 1 < cols.length &&
        cols[end + 1][0] === cols[end][0] + 1 &&
        cols[end + 1][1] === row
      ) {
        end++;
      }

      const endCol = cols[end][0];

      bars.push({
        clippedLeft: item.first < weekStart + startCol,
        clippedRight: item.last > weekStart + endCol,
        id: item.id,
        row,
        span: endCol - startCol + 1,
        startCol,
      });

      index = end + 1;
    }
  }

  return { bars, more, rows: drawn };
}

/** The all-day row's height in px: 4 px of padding plus a 22 px pitch per row, at least 26 px. */
export function allDayHeight(rows: number, { cap = 4, expanded = false } = {}): number {
  return Math.max(26, 4 + DAY_ROW_PITCH * (expanded ? rows : Math.min(rows, cap)));
}

/**
 * Whether a timed event belongs in the all-day row: about a day or more of real time, read
 * through daylight-saving changes (logic-specs §13). `elapsedMinutes` is the real duration;
 * `reachesNextDay` is whether the end is at or past the start's wall-clock time on the next day.
 */
export function isMultiDay(elapsedMinutes: number, reachesNextDay: boolean): boolean {
  return (
    elapsedMinutes >= 25 * MINUTES_PER_HOUR - 1 ||
    (elapsedMinutes >= 23 * MINUTES_PER_HOUR - 1 && reachesNextDay)
  );
}

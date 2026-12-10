const wallClock = (date: Date) =>
  Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  );

function fromWallClock(time: number): Date {
  const wall = new Date(time);

  return new Date(
    wall.getUTCFullYear(),
    wall.getUTCMonth(),
    wall.getUTCDate(),
    wall.getUTCHours(),
    wall.getUTCMinutes(),
    wall.getUTCSeconds(),
    wall.getUTCMilliseconds(),
  );
}

/**
 * Keeps a start and end pair in order when one of them changes: a start moved past the end moves
 * the end by as much on the local clock (the duration stays, across DST too), and an end set
 * before the start swaps the two, as in Asana. Returns the pair to save.
 */
export function pairRange({
  changed,
  end,
  previous,
  start,
}: {
  changed: 'end' | 'start';
  end: Date | null;
  previous: Date | null;
  start: Date | null;
}): { end: Date | null; start: Date | null } {
  if (!start || !end || start.getTime() <= end.getTime()) return { end, start };

  if (changed === 'end') return { end: start, start: end };

  const delta = wallClock(start) - wallClock(previous ?? end);
  const moved = fromWallClock(wallClock(end) + Math.max(delta, 0));

  return { end: moved.getTime() < start.getTime() ? start : moved, start };
}

/**
 * Keeps a start and end pair in order when one of them changes: a start moved past the end moves
 * the end by as much (the duration stays), and an end set before the start swaps the two, as in
 * Asana. Returns the pair to save.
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

  const delta = previous ? start.getTime() - previous.getTime() : start.getTime() - end.getTime();

  return { end: new Date(Math.max(end.getTime() + Math.max(delta, 0), start.getTime())), start };
}

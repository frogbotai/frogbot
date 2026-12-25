import { setImmediate } from 'node:timers';

/** Statements waiting for a turn, first come first served. */
export type Line = { since: number; waiting: Array<() => void> };

const TURN_BUDGET = 25;

export const createLine = (): Line => ({ since: performance.now(), waiting: [] });

/**
 * Makes a function that runs one statement when it's its turn. libsql runs every statement
 * synchronously, so a chain of awaited statements never lets the event loop turn: nobody else is
 * served, and finished statements aren't freed.
 *
 * A request runs for 25 ms, then its next statement waits in the request's own line. Each turn of
 * the loop lets one waiter go for another 25 ms, and every second turn goes to the oldest line. So
 * a page doesn't queue behind the thousand statements a bulk edit lined up, and new requests can't
 * starve a long one.
 *
 * A transaction passes its own `line`, so a statement that arrives while others wait goes behind
 * them. A `last` statement, such as the commit, runs after everything issued before it.
 */
export function createTurns() {
  const lines: Line[] = [];
  let current = createLine();
  let deadline: number | undefined;
  let scheduled = false;
  let oldestNext = true;

  const schedule = () => {
    scheduled = true;
    setImmediate(release);
    setImmediate(settle);
  };

  const nextLine = () => {
    const oldest = lines.reduce((a, b) => (b.since < a.since ? b : a));
    const next = (!oldestNext && lines.find((line) => line !== oldest)) || oldest;

    oldestNext = !oldestNext;
    lines.splice(lines.indexOf(next), 1);

    return next;
  };

  const release = () => {
    if (lines.length === 0) return;

    current = nextLine();
    deadline = performance.now() + TURN_BUDGET;
    current.waiting.shift()!();

    if (current.waiting.length > 0) lines.push(current);
  };

  const settle = () => {
    current = createLine();
    deadline = undefined;
    scheduled = false;

    if (lines.length > 0) schedule();
  };

  const take = (line = current, last = false): Promise<void> | undefined => {
    const now = performance.now();
    const free = line.waiting.length === 0;

    deadline ??= now + TURN_BUDGET;

    if (!scheduled) schedule();
    if (now < deadline && (free || (line === current && !last))) return undefined;
    if (free) lines.push(line);

    return new Promise((resolve) => line.waiting.push(resolve));
  };

  return async <T>(call: () => Promise<T>, line?: Line, last?: boolean): Promise<T> => {
    await take(line, last);

    return call();
  };
}

import { nextTick } from 'node:process';
import { setImmediate } from 'node:timers';

/** Statements waiting for a turn. The first `ahead` of them continue work that already began. */
export type Line = { since: number; ahead: number; waiting: Array<() => void> };

const TURN_BUDGET = 10;
const LONGEST_READ = 100;
const TOGETHER = 16;

export const createLine = (): Line => ({ since: performance.now(), ahead: 0, waiting: [] });

async function settled() {
  await Promise.resolve();
  await new Promise<void>((resolve) => nextTick(resolve));
}

/**
 * Runs a statement when it's its turn. libsql runs every statement synchronously, so a chain of
 * awaited statements never lets the event loop turn: nobody else is served, and finished statements
 * aren't freed.
 *
 * After 10 ms of statements, the next one waits in its request's own line. Each turn of the loop
 * serves one line for another 10 ms, and every second turn goes to the oldest line. So a page
 * doesn't queue behind the thousand statements a bulk edit lined up, and new requests can't starve
 * a long one.
 *
 * Outside a transaction, only a request's first read waits, or a read right after `wrote`, or any
 * read after 100 ms. A create reads the last place on the board, reserves its number with an
 * `update`, then inserts its row, so nobody else may create in between.
 *
 * A line lets 16 statements go at a time, and what they lead to goes before the rest. So a bulk
 * edit finishes some records before it starts others and holds little in memory, and it still runs
 * the same statement for several records back to back, which is much faster than one by one.
 *
 * A transaction passes its own `line`. A `last` statement, such as its commit, runs after
 * everything issued before it.
 */
export function createTurns() {
  const lines = new Set<Line>();
  let current = createLine();
  let claimed = false;
  let started: number | undefined;
  let saved = false;
  let scheduled = false;
  let oldestNext = true;

  const schedule = () => {
    scheduled = true;
    setImmediate(serve);
    setImmediate(finish);
  };

  const nextLine = () => {
    const all = [...lines];
    const oldest = all.reduce((a, b) => (b.since < a.since ? b : a));
    const next = (!oldestNext && all.find((line) => line !== oldest)) || oldest;

    oldestNext = !oldestNext;

    return next;
  };

  const serve = async () => {
    if (lines.size === 0) return;

    const line = nextLine();

    claimed = true;
    current = line;
    started = performance.now();

    do {
      line.ahead = 0;

      for (const go of line.waiting.splice(0, TOGETHER)) go();

      await settled();
    } while (line.waiting.length > 0 && performance.now() < started + TURN_BUDGET);

    lines.delete(line);

    if (line.waiting.length > 0) lines.add(line);
  };

  const unclaim = () => {
    current = createLine();
    claimed = false;
  };

  const finish = () => {
    unclaim();
    started = undefined;
    scheduled = false;

    if (lines.size > 0) schedule();
  };

  const take = (line?: Line, last = false): Promise<void> | undefined => {
    const now = performance.now();
    const own = line ?? current;
    const continues = own === current && !last;

    const budget = line || saved || !claimed ? TURN_BUDGET : LONGEST_READ;

    started ??= now;

    if (!scheduled) schedule();

    if (!claimed) {
      claimed = true;
      void settled().then(unclaim);
    }

    if (now < started + budget && (continues || own.waiting.length === 0)) return undefined;

    lines.add(own);

    return new Promise((resolve) => {
      own.waiting.splice(continues ? own.ahead++ : own.waiting.length, 0, resolve);
    });
  };

  return {
    async run<T>(call: () => Promise<T>, line?: Line, last?: boolean): Promise<T> {
      await take(line, last);
      saved = false;

      return call();
    },
    wrote() {
      saved = true;
    },
  };
}

import { drainOnStop } from '../../jobs/stop.js';

/** How long a stopping server waits for its turns before it hands its job turns over. */
export const TURN_DRAIN_WINDOW = 25_000;

/** How long a handed-over turn gets to save its replay log and give its lease up. */
export const TURN_HANDOVER_WINDOW = 2_000;

type LocalTurn = {
  ended: Promise<unknown>;
  handOver?: () => void;
};

const turns = new Map<string, LocalTurn>();
const handedOver = new Set<string>();
let draining: Promise<void> | undefined;

/**
 * Tracks a turn this process runs, so a SIGTERM or SIGINT waits for it. `handOver` marks a job
 * turn, which the drain cuts off and hands to another server when it outlasts the window.
 */
export function trackLocalTurn({
  turnId,
  ended,
  handOver,
}: {
  turnId: string;
  ended: Promise<unknown>;
  handOver?: () => void;
}): void {
  turns.set(turnId, { ended, ...(handOver ? { handOver } : {}) });
  drainOnStop(drainTurns);

  void ended.finally(() => {
    if (turns.get(turnId)?.ended === ended) turns.delete(turnId);
  });
}

/** Whether this process is draining, so it starts no turn job and resumes none. */
export function isDraining(): boolean {
  return draining !== undefined;
}

/** Whether the drain handed the turn `turnId` over to another server. */
export function wasHandedOver(turnId: string): boolean {
  return handedOver.has(turnId);
}

/**
 * Drains this process's turns: it stops starting turn jobs, waits up to `window` for its turns,
 * then hands every job turn still running to another server. Request-hosted turns are left to end
 * as the process does.
 */
export function drainTurns({ window = TURN_DRAIN_WINDOW } = {}): Promise<void> {
  draining ??= (async () => {
    await within(
      [...turns.values()].map(({ ended }) => ended),
      window,
    );

    const left = [...turns].filter(([, turn]) => turn.handOver);

    for (const [turnId, turn] of left) {
      handedOver.add(turnId);
      turn.handOver!();
    }

    await within(
      left.map(([, turn]) => turn.ended),
      TURN_HANDOVER_WINDOW,
    );
  })();

  return draining;
}

/** Ends a drain, for a test that keeps using this process afterwards. */
export function resetTurnDrain(): void {
  draining = undefined;
  handedOver.clear();
}

async function within(promises: Promise<unknown>[], ms: number): Promise<void> {
  if (promises.length === 0) return;

  let timer: NodeJS.Timeout | undefined;

  await Promise.race([
    Promise.allSettled(promises),
    new Promise((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

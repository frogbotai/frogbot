import { drainOnStop } from '../../utilities/stopSignal.js';

/** How long a stopping server waits for its turns before it hands its job turns over. */
export const TURN_DRAIN_WINDOW = 25_000;

/** How long a handed-over turn gets to save its replay log and give its lease up. */
export const TURN_HANDOVER_WINDOW = 2_000;

type LocalTurn = {
  ended: Promise<unknown>;
  handOver?: () => void;
};

const turns = new Map<string, LocalTurn>();
const held = new Set<Promise<unknown>>();
const handedOver = new Set<string>();
let draining: Promise<void> | undefined;
let waiting = false;
let wake: (() => void) | undefined;

/**
 * Tracks a turn this process runs, so a SIGTERM or SIGINT waits for it. `handOver` marks a job
 * turn, which the drain cuts off and hands to another server when it outlasts the window. A job
 * turn that starts after the drain's window is handed over at once.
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

  if (waiting) wake?.();
  else if (draining && handOver) handOverTurn(turnId, handOver);
}

/**
 * Makes a drain wait for `work` within its window, as for a queued message that starts once a
 * turn ends, so the process doesn't exit before that work has queued its turn.
 */
export function holdDrain(work: Promise<unknown>): void {
  const settled = work.catch(() => undefined);

  held.add(settled);

  void settled.then(() => held.delete(settled));

  if (waiting) wake?.();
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
 * Drains this process's turns: it stops starting turn jobs, waits up to `window` from now for its
 * turns and held work, counting those that start during the wait, then hands every job turn still
 * running to another server. Request-hosted turns are left to end as the process does.
 */
export function drainTurns({ window = TURN_DRAIN_WINDOW } = {}): Promise<void> {
  draining ??= (async () => {
    waiting = true;
    await waitForWork(Date.now() + window);
    waiting = false;

    const left = [...turns].filter(([, turn]) => turn.handOver);

    for (const [turnId, turn] of left) handOverTurn(turnId, turn.handOver!);

    await within([...left.map(([, turn]) => turn.ended), ...held], TURN_HANDOVER_WINDOW);
  })();

  return draining;
}

function handOverTurn(turnId: string, handOver: () => void): void {
  handedOver.add(turnId);
  handOver();
}

async function waitForWork(deadline: number): Promise<void> {
  while (turns.size > 0 || held.size > 0) {
    const left = deadline - Date.now();

    if (left <= 0) return;

    const woken = new Promise<void>((resolve) => {
      wake = resolve;
    });

    await within([Promise.race([Promise.allSettled(pending()), woken])], left);
  }
}

function pending(): Promise<unknown>[] {
  return [...[...turns.values()].map(({ ended }) => ended), ...held];
}

/** Ends a drain, for a test that keeps using this process afterwards. */
export function resetTurnDrain(): void {
  draining = undefined;
  waiting = false;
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

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  drainTurns,
  holdDrain,
  isDraining,
  resetTurnDrain,
  trackLocalTurn,
  TURN_DRAIN_WINDOW,
  wasHandedOver,
} from '../../../../../packages/frogbot/src/chat/turn/drain.js';

vi.mock('../../../../../packages/frogbot/src/utilities/stopSignal.js', () => ({
  drainOnStop: vi.fn(),
}));

function turn(turnId: string, { job = false } = {}) {
  let end!: () => void;
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });

  const handOver = vi.fn(() => end());

  trackLocalTurn({ turnId, ended, ...(job ? { handOver } : {}) });

  return { end, handOver };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  resetTurnDrain();
  vi.useRealTimers();
});

it('resolves at once with no turns, and stays draining', async () => {
  await drainTurns();

  expect(isDraining()).toBe(true);
});

it('waits for turns that end within the window and hands none over', async () => {
  const short = turn('short', { job: true });
  const drained = drainTurns();

  await vi.advanceTimersByTimeAsync(1_000);
  short.end();
  await drained;

  expect(short.handOver).not.toHaveBeenCalled();
  expect(wasHandedOver('short')).toBe(false);
});

it('hands over only the job turns still running after the window', async () => {
  const done = turn('done', { job: true });
  const job = turn('job', { job: true });
  const inline = turn('inline');
  let drained = false;

  void drainTurns().then(() => {
    drained = true;
  });

  done.end();
  await vi.advanceTimersByTimeAsync(TURN_DRAIN_WINDOW - 1);

  expect(job.handOver).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);

  expect(job.handOver).toHaveBeenCalledOnce();
  expect(wasHandedOver('job')).toBe(true);
  expect(wasHandedOver('inline')).toBe(false);

  await vi.waitFor(() => expect(drained).toBe(true));

  inline.end();
});

it('hands over a job turn that starts after an empty drain finished its wait', async () => {
  void drainTurns();
  await vi.advanceTimersByTimeAsync(10);

  const late = turn('late', { job: true });

  await vi.advanceTimersByTimeAsync(TURN_DRAIN_WINDOW + 3_000);

  expect(late.handOver).toHaveBeenCalledOnce();
  expect(wasHandedOver('late')).toBe(true);
});

it('gives a job turn that starts just after the signal the rest of the window', async () => {
  const early = turn('early', { job: true });

  void drainTurns();
  await vi.advanceTimersByTimeAsync(10);

  const late = turn('late', { job: true });

  await vi.advanceTimersByTimeAsync(990);
  early.end();
  await vi.advanceTimersByTimeAsync(1_000);

  expect(late.handOver).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(TURN_DRAIN_WINDOW);

  expect(late.handOver).toHaveBeenCalledOnce();
});

it('waits for work held during the drain, such as a queued message starting', async () => {
  let start!: () => void;
  const promotion = new Promise<void>((resolve) => {
    start = resolve;
  });

  let drained = false;

  void drainTurns().then(() => {
    drained = true;
  });

  holdDrain(promotion);
  await vi.advanceTimersByTimeAsync(1_000);

  expect(drained).toBe(false);

  start();
  await vi.waitFor(() => expect(drained).toBe(true));
});

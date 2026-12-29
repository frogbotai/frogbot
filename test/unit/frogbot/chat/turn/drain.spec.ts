import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  drainTurns,
  isDraining,
  resetTurnDrain,
  trackLocalTurn,
  TURN_DRAIN_WINDOW,
  wasHandedOver,
} from '../../../../../packages/frogbot/src/chat/turn/drain.js';

vi.mock('../../../../../packages/frogbot/src/jobs/stop.js', () => ({ drainOnStop: vi.fn() }));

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

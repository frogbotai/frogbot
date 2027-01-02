import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cancelTurnEventExpiry,
  expireTurnEvents,
  TURN_EVENT_TIMING,
} from '../../../../../packages/frogbot/src/chat/turn/events.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

function makeApp() {
  let open = true;

  const query = <T>(result: T) =>
    vi.fn(() => (open ? Promise.resolve(result) : Promise.reject(new Error('closed'))));

  const frogbot = {
    logger: { error: vi.fn() },
    findByID: query({ state: 'idle' }),
    delete: query({ docs: [] }),
  };

  const req = { frogbot } as unknown as FrogBotRequest;

  Object.assign(frogbot, { createRequest: () => Promise.resolve(req) });

  return {
    req,
    frogbot,
    close: () => {
      open = false;
    },
  };
}

describe('expireTurnEvents', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('deletes the log after the grace period', async () => {
    const { req, frogbot } = makeApp();

    expireTurnEvents({ req, chatId: 1 });
    await vi.advanceTimersByTimeAsync(TURN_EVENT_TIMING.graceMs);

    expect(frogbot.delete).toHaveBeenCalledOnce();
  });

  it('leaves the database alone once its app closes, and keeps the timers of other apps', async () => {
    const closing = makeApp();
    const running = makeApp();

    expireTurnEvents({ req: closing.req, chatId: 1 });
    expireTurnEvents({ req: closing.req, chatId: 2 });
    expireTurnEvents({ req: running.req, chatId: 1 });
    await cancelTurnEventExpiry(closing.req.frogbot);
    closing.close();
    await vi.advanceTimersByTimeAsync(TURN_EVENT_TIMING.graceMs);

    expect(closing.frogbot.findByID).not.toHaveBeenCalled();
    expect(closing.frogbot.logger.error).not.toHaveBeenCalled();
    expect(running.frogbot.delete).toHaveBeenCalledOnce();
  });

  it('waits for a cleanup that already started', async () => {
    const { req, frogbot, close } = makeApp();
    let finish!: () => void;

    frogbot.delete.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve({ docs: [] });
      }),
    );

    expireTurnEvents({ req, chatId: 1 });
    await vi.advanceTimersByTimeAsync(TURN_EVENT_TIMING.graceMs);

    const closed = vi.fn();
    const closing = cancelTurnEventExpiry(req.frogbot).then(() => {
      close();
      closed();
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(closed).not.toHaveBeenCalled();

    finish();
    await closing;

    expect(frogbot.logger.error).not.toHaveBeenCalled();
  });
});

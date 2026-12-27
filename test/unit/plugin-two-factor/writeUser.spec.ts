import type { FrogBotRequest } from 'frogbot';
import type * as frogbotModule from 'frogbot';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { writeUser } from '../../../packages/plugins/plugin-two-factor/src/context.js';

const transactions = vi.hoisted(() => ({
  owns: false,
  commitTransaction: vi.fn(() => Promise.resolve()),
  initTransaction: vi.fn(() => Promise.resolve(transactions.owns)),
  killTransaction: vi.fn(() => Promise.resolve()),
}));

vi.mock('frogbot', async (original) => ({
  ...(await original<typeof frogbotModule>()),
  commitTransaction: transactions.commitTransaction,
  initTransaction: transactions.initTransaction,
  killTransaction: transactions.killTransaction,
}));

function failingRequest(): FrogBotRequest {
  return {
    frogbot: {
      collections: { users: { config: { auth: {} } } },
      db: {
        updateOne: vi.fn(() => Promise.reject(new Error('write failed'))),
      },
    },
  } as never;
}

describe('two-factor writeUser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("leaves the caller's transaction alone when its write fails", async () => {
    transactions.owns = false;

    await expect(
      writeUser({ req: failingRequest(), slug: 'users', id: 1, data: { x: 1 } }),
    ).rejects.toThrow('write failed');

    expect(transactions.killTransaction).not.toHaveBeenCalled();
  });

  it('rolls back the transaction it started when its write fails', async () => {
    transactions.owns = true;

    await expect(
      writeUser({ req: failingRequest(), slug: 'users', id: 1, data: { x: 1 } }),
    ).rejects.toThrow('write failed');

    expect(transactions.killTransaction).toHaveBeenCalledTimes(1);
    expect(transactions.commitTransaction).not.toHaveBeenCalled();
  });
});

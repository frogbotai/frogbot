import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentInstance } from '../../../../../packages/frogbot/src/agents/types.js';
import type { StreamTurnProps } from '../../../../../packages/frogbot/src/chat/turn/streamTurn.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

const mocks = vi.hoisted(() => ({
  releaseTurn: vi.fn(),
  streamTurn: vi.fn(),
}));

vi.mock('../../../../../packages/frogbot/src/chat/turn/state.js', () => ({
  releaseTurn: mocks.releaseTurn,
  requestStop: vi.fn(),
  TURN_LEASE_DURATION: 60_000,
}));

vi.mock('../../../../../packages/frogbot/src/chat/turn/streamTurn.js', () => ({
  streamTurn: mocks.streamTurn,
}));

const { hostTurn, isJobTurn, runsAsJob, takeTurnWaiter } =
  await import('../../../../../packages/frogbot/src/chat/turn/hostTurn.js');

function agent(job?: boolean): AgentInstance {
  return {
    slug: 'support',
    config: { slug: 'support', ...(job === undefined ? {} : { turn: { job } }) },
  } as AgentInstance;
}

function props({
  job,
  appJob,
  context = {},
}: {
  job?: boolean;
  appJob?: boolean;
  context?: Record<string, unknown>;
}) {
  const queue = vi.fn(() => Promise.resolve({ id: 'job-1' }));
  const runByID = vi.fn(() => new Promise<void>(() => {}));

  const req = {
    user: { id: 7, collection: 'users' },
    context,
    locale: 'en',
    headers: new Headers({ authorization: 'JWT secret' }),
    frogbot: {
      config: { ai: appJob === undefined ? {} : { turn: { job: appJob } } },
      jobs: { queue, runByID },
      logger: { error: vi.fn() },
    },
  };

  return {
    queue,
    runByID,
    props: {
      req: req as never as FrogBotRequest,
      agent: agent(job),
      claim: { chatId: 'chat-1', attempt: 'turn-1' },
      uiMessages: [],
      selection: {},
      clientTools: { kinds: [] },
    } satisfies StreamTurnProps,
  };
}

describe('isJobTurn', () => {
  it('follows the agent, then the app, then defaults to false', () => {
    expect(isJobTurn({ agent: agent(), config: { ai: undefined } })).toBe(false);
    expect(isJobTurn({ agent: agent(), config: { ai: { turn: { job: true } } as never } })).toBe(
      true,
    );
    expect(
      isJobTurn({ agent: agent(false), config: { ai: { turn: { job: true } } as never } }),
    ).toBe(false);
    expect(isJobTurn({ agent: agent(true), config: { ai: {} as never } })).toBe(true);
  });
});

describe('runsAsJob', () => {
  it.each([
    [null, true],
    [undefined, true],
    [0, false],
    ['tx-1', false],
  ] as const)('checks the resolved transaction ID %s', async (id, expected) => {
    const { props: turn } = props({ appJob: true });

    Object.assign(turn.req, { transactionID: Promise.resolve(id) });

    await expect(runsAsJob(turn)).resolves.toBe(expected);
  });
});

describe('hostTurn', () => {
  beforeEach(() => {
    mocks.releaseTurn.mockReset();
    mocks.streamTurn.mockReset();
  });

  it('runs an in-request turn inline and queues nothing', async () => {
    const { props: turn, queue } = props({});
    const stream = { ended: Promise.resolve('finished') };

    mocks.streamTurn.mockResolvedValue(stream);

    await expect(hostTurn(turn)).resolves.toBe(stream);
    expect(queue).not.toHaveBeenCalled();
  });

  it('queues a job turn with only its input, and starts it at once', async () => {
    const { props: turn, queue, runByID } = props({ appJob: true });

    void hostTurn(turn);

    await vi.waitFor(() =>
      expect(runByID).toHaveBeenCalledWith({ id: 'job-1', overrideAccess: true }),
    );

    expect(queue).toHaveBeenCalledWith(
      expect.objectContaining({
        task: 'frogbot-run-turn',
        queue: 'frogbot',
        input: {
          chatId: 'chat-1',
          agent: 'support',
          turnId: 'turn-1',
          user: { collection: 'users', id: 7 },
          overrideAccess: false,
          locale: 'en',
          context: {},
          selection: {},
          clientTools: { kinds: [] },
        },
      }),
    );
    expect(mocks.streamTurn).not.toHaveBeenCalled();
    expect(takeTurnWaiter('turn-1')).toBeDefined();
  });

  it('keeps a turn inline when a custom auth strategy signed its user in', async () => {
    const { props: turn, queue } = props({ appJob: true });
    const stream = { ended: Promise.resolve('finished') };

    Object.assign(turn.req, { user: { id: 7, collection: 'users', _strategy: 'api-key' } });
    mocks.streamTurn.mockResolvedValue(stream);

    await expect(hostTurn(turn)).resolves.toBe(stream);
    expect(queue).not.toHaveBeenCalled();
  });

  it('keeps a turn inline when its request is inside a database transaction', async () => {
    const { props: turn, queue } = props({ appJob: true });
    const stream = { ended: Promise.resolve('finished') };

    Object.assign(turn.req, { transactionID: Promise.resolve('tx-1') });
    mocks.streamTurn.mockResolvedValue(stream);

    await expect(hostTurn(turn)).resolves.toBe(stream);
    expect(queue).not.toHaveBeenCalled();
  });

  it('refuses a context JSON cannot carry before queueing, naming the key', async () => {
    const { props: turn, queue } = props({ job: true, context: { ok: 'yes', send: () => {} } });

    await expect(hostTurn(turn)).rejects.toMatchObject({
      code: 'turn.context-not-serializable',
      data: { key: 'send' },
    });
    expect(queue).not.toHaveBeenCalled();
    expect(mocks.releaseTurn).toHaveBeenCalledWith(
      expect.objectContaining({ claim: turn.claim, state: 'idle' }),
    );
  });
});

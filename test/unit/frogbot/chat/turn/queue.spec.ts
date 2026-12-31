import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentConfig } from '../../../../../packages/frogbot/src/agents/types.js';
import type { FrogBot } from '../../../../../packages/frogbot/src/frogbot.js';

const mocks = vi.hoisted(() => ({
  claimTurn: vi.fn(),
  releaseTurn: vi.fn(),
  streamTurn: vi.fn(),
  updateIfVersion: vi.fn(),
}));

vi.mock('../../../../../packages/frogbot/src/chat/turn/state.js', () => ({
  claimTurn: mocks.claimTurn,
  releaseTurn: mocks.releaseTurn,
}));

vi.mock('../../../../../packages/frogbot/src/chat/turn/streamTurn.js', () => ({
  allClientTools: () => ({ kinds: [] }),
  streamTurn: mocks.streamTurn,
}));

vi.mock('../../../../../packages/frogbot/src/database/compareAndSet.js', () => ({
  updateIfVersion: mocks.updateIfVersion,
}));

vi.mock('../../../../../packages/frogbot/src/chat/turn/messages.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadChatHistory: () => Promise.resolve([]),
}));

const { runQueuedTurn } = await import('../../../../../packages/frogbot/src/chat/turn/queue.js');

const message = {
  id: 'message-1',
  version: 0,
  status: 'queued',
  author: { user: { collection: 'users', id: 'user-1' } },
};

function makeFrogBot({
  mode,
  queued = message,
}: {
  mode?: AgentConfig['mode'];
  queued?: typeof message & { author: { via?: 'code' } };
}): FrogBot {
  const chat = { id: 'chat-1', agent: 'helper', user: 'user-1' };
  const user = { id: 'user-1' };
  const frogbot = {
    agents: {
      helper: {
        slug: 'helper',
        config: { slug: 'helper', ...(mode && { mode }) },
        aiAgent: { tools: {} },
      },
    },
    config: {
      chat: { enabled: true, chatsSlug: 'chats', messagesSlug: 'messages' },
      _internal: { payloadConfig: Promise.resolve({ admin: { user: 'users' } }) },
    },
    createRequest: vi.fn(({ user: actor }: { user?: unknown } = {}) =>
      Promise.resolve({ frogbot, user: actor ?? null, context: {} }),
    ),
    find: vi.fn(() => Promise.resolve({ docs: [queued] })),
    findByID: vi.fn(({ collection }: { collection: string }) =>
      Promise.resolve(collection === 'chats' ? chat : user),
    ),
  };

  return frogbot as unknown as FrogBot;
}

describe('runQueuedTurn and agent modes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.claimTurn.mockResolvedValue({ chatId: 'chat-1', attempt: 'attempt-1' });
    mocks.releaseTurn.mockResolvedValue(false);
    mocks.updateIfVersion.mockResolvedValue(true);
    mocks.streamTurn.mockResolvedValue({ persistence: Promise.resolve() });
  });

  it("discards a person's queued message to a subagent instead of running it", async () => {
    await runQueuedTurn({ frogbot: makeFrogBot({ mode: 'subagent' }), chatId: 'chat-1' });

    expect(mocks.streamTurn).not.toHaveBeenCalled();
    expect(mocks.updateIfVersion).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'message-1', data: { deletedAt: expect.any(String) } }),
    );
  });

  it('runs a message that code queued on a subagent chat', async () => {
    await runQueuedTurn({
      frogbot: makeFrogBot({
        mode: 'subagent',
        queued: { ...message, author: { ...message.author, via: 'code' } },
      }),
      chatId: 'chat-1',
    });

    expect(mocks.streamTurn).toHaveBeenCalledOnce();
  });

  it('runs a queued message to an agent people can chat with', async () => {
    await runQueuedTurn({ frogbot: makeFrogBot({ mode: 'all' }), chatId: 'chat-1' });

    expect(mocks.streamTurn).toHaveBeenCalledOnce();
  });

  it('runs a message sent while it held the chat for one that was gone', async () => {
    const frogbot = makeFrogBot({ mode: 'all' });

    mocks.releaseTurn.mockResolvedValue(true);

    vi.mocked(frogbot.find)
      .mockResolvedValueOnce({ docs: [message] } as never)
      .mockResolvedValueOnce({ docs: [] } as never);

    await runQueuedTurn({ frogbot, chatId: 'chat-1' });

    expect(mocks.streamTurn).toHaveBeenCalledOnce();
  });
});

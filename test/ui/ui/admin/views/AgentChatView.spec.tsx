import { beforeEach, describe, expect, it, vi } from 'vitest';

const canUseAgent = vi.fn();
const findByID = vi.fn();
const loadChatThread = vi.fn();
const logError = vi.fn();
const notFound = vi.fn((): never => {
  throw new Error('NOT_FOUND');
});

vi.mock('frogbot', () => ({
  getCachedFrogBot: () => ({
    config: { chat: { enabled: true, chatsSlug: 'conversations', messagesSlug: 'turns' } },
  }),
}));

vi.mock('frogbot/internal', () => ({
  canUseAgent: (args: unknown) => canUseAgent(args),
  toPayloadRequest: (req: unknown) => req,
}));

vi.mock('../../../../../packages/ui/src/admin/views/Chat/ChatView.client', () => ({
  ChatViewClient: () => null,
}));

vi.mock('../../../../../packages/ui/src/admin/views/Chat/chatViewProps', () => ({
  buildChatViewProps: () => ({}),
  loadChatThread: (args: unknown) => loadChatThread(args),
  toInitialChat: ({ id }: { id: string }) => ({ id }),
}));

import {
  AgentChatView,
  type AgentChatViewProps,
} from '../../../../../packages/ui/src/admin/views/Chat/AgentChatView';

const agents = {
  sales: { slug: 'sales', config: {} },
  hidden: { slug: 'hidden', config: { hidden: true } },
  off: { slug: 'off', config: { admin: { page: false } } },
  helper: { slug: 'helper', config: { mode: 'subagent' } },
  refused: { slug: 'refused', config: {} },
};

const req = {
  frogbot: { agents, logger: { error: logError } },
  payload: { findByID },
  user: { id: 'user-1' },
} as unknown as AgentChatViewProps['req'];

function view(agent: string, chatId?: string) {
  return AgentChatView({
    agent,
    basePath: `/admin/projects/${agent}`,
    ...(chatId === undefined ? {} : { chatId }),
    notFound,
    req,
  });
}

describe('AgentChatView', () => {
  beforeEach(() => {
    canUseAgent.mockReset();

    canUseAgent.mockImplementation(({ agent }: { agent: { slug: string } }) =>
      Promise.resolve(
        agent.slug === 'refused' ? { allowed: false, denied: 'access' } : { allowed: true },
      ),
    );

    findByID.mockReset();
    loadChatThread.mockReset();
    loadChatThread.mockResolvedValue({ initialMessages: [] });
    logError.mockReset();
    notFound.mockClear();
  });

  it.each(['missing', 'helper', 'refused'])('is not found for the %s agent', async (agent) => {
    await expect(view(agent)).rejects.toThrow('NOT_FOUND');
    expect(findByID).not.toHaveBeenCalled();
  });

  it.each(['sales', 'hidden', 'off'])(
    'opens a new chat with %s, as the agent API allows',
    async (agent) => {
      await expect(view(agent)).resolves.not.toBeNull();
      expect(notFound).not.toHaveBeenCalled();
    },
  );

  it('is not found when loading the chat throws, and logs the error', async () => {
    const error = new Error('invalid id');
    findByID.mockRejectedValue(error);

    await expect(view('sales', 'not-an-id')).rejects.toThrow('NOT_FOUND');
    expect(logError).toHaveBeenCalledWith(
      { err: error, chatId: 'not-an-id' },
      '[frogbot] Loading the agent chat failed',
    );
  });

  it("is not found for another agent's chat", async () => {
    findByID.mockResolvedValue({ id: 'c1', agent: 'other' });

    await expect(view('sales', 'c1')).rejects.toThrow('NOT_FOUND');
  });

  it("opens the agent's own chat as the person, never overriding access", async () => {
    findByID.mockResolvedValue({ id: 'c1', agent: 'sales' });

    await expect(view('sales', 'c1')).resolves.not.toBeNull();
    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'c1', overrideAccess: false, user: { id: 'user-1' } }),
    );
  });
});

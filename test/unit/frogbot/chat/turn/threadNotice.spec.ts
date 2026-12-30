import { beforeEach, describe, expect, it, vi } from 'vitest';

const { promoteQueuedMessage } = vi.hoisted(() => ({ promoteQueuedMessage: vi.fn() }));

vi.mock('../../../../../packages/frogbot/src/chat/turn/queue.js', () => ({ promoteQueuedMessage }));

import { reportThreadEnd } from '../../../../../packages/frogbot/src/chat/turn/threadNotice.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

type Row = Record<string, unknown> & { id: string | number };

function makeApp() {
  const chats: Row[] = [
    { id: 1, user: 'u1', agent: 'coordinator' },
    { id: 2, user: 'u1', agent: 'builder', kind: 'thread', parentChat: 1, title: 'Build it' },
    { id: 3, user: 'u1', agent: 'builder' },
  ];

  const messages: Row[] = [
    {
      id: 'm1',
      chat: 2,
      role: 'assistant',
      parts: [{ type: 'text', text: 'Built.' }],
      createdAt: '2026-12-30T00:00:00.000Z',
    },
  ];

  let created = 0;

  const matches = (row: Row, where: unknown): boolean => {
    const { and } = where as { and: Record<string, { equals?: unknown }>[] };

    return and.every((clause) =>
      Object.entries(clause).every(([key, condition]) =>
        condition.equals === undefined ? true : String(row[key]) === String(condition.equals),
      ),
    );
  };

  const frogbot = {
    config: {
      admin: { user: 'users' },
      chat: { enabled: true, chatsSlug: 'chats', messagesSlug: 'messages' },
    },
    logger: { error: vi.fn() },
    findByID: vi.fn(({ id }: { id: number }) =>
      Promise.resolve(chats.find((chat) => chat.id === id) ?? null),
    ),
    find: vi.fn(({ where, sort }: { where: unknown; sort?: string[] }) => {
      const docs = messages.filter((message) => matches(message, where));

      return Promise.resolve({ docs: sort?.[0]?.startsWith('-') ? [...docs].reverse() : docs });
    }),
    create: vi.fn(({ data }: { data: Row }) => {
      created += 1;
      messages.push({ ...data, createdAt: `2026-12-30T00:00:0${created}.000Z` });

      return Promise.resolve(data);
    }),
    delete: vi.fn(({ id }: { id: string }) => {
      messages.splice(
        messages.findIndex((message) => message.id === id),
        1,
      );

      return Promise.resolve({});
    }),
  };

  const req = { frogbot, transactionID: null } as unknown as FrogBotRequest;

  (frogbot as unknown as { createRequest: () => Promise<FrogBotRequest> }).createRequest = () =>
    Promise.resolve(req);

  const notices = () => messages.filter((message) => message.chat === 1);

  return { req, frogbot, notices };
}

describe('reportThreadEnd', () => {
  beforeEach(() => {
    promoteQueuedMessage.mockReset().mockResolvedValue(undefined);
  });

  it("queues one notice in the parent with the thread's final text, as the owner's code", async () => {
    const { req, notices } = makeApp();

    await reportThreadEnd({ req, threadId: 2, turnId: 't1', outcome: 'completed' });

    expect(notices()).toEqual([
      expect.objectContaining({
        chat: 1,
        role: 'user',
        status: 'queued',
        delivery: 'queue',
        clientNonce: 'thread-notice:2:t1:completed',
        author: { user: { collection: 'users', id: 'u1' }, via: 'code' },
        parts: [
          {
            type: 'text',
            text: expect.stringContaining(
              'Thread "Build it" (threadId 2) is done.\n\nIts last reply:\nBuilt.',
            ),
          },
        ],
      }),
    ]);
    expect(promoteQueuedMessage).toHaveBeenCalledExactlyOnceWith({ req, chatId: 1 });
  });

  it('sends nothing for a repeat of the same end, even when the repeats run at once', async () => {
    const { req, notices } = makeApp();
    const end = { req, threadId: 2, turnId: 't1', outcome: 'completed' } as const;

    await Promise.all([reportThreadEnd(end), reportThreadEnd(end)]);
    await reportThreadEnd(end);

    expect(notices()).toHaveLength(1);
    expect(promoteQueuedMessage).toHaveBeenCalledOnce();
  });

  it('sends one notice per turn and outcome', async () => {
    const { req, notices } = makeApp();

    await reportThreadEnd({ req, threadId: 2, turnId: 't1', outcome: 'completed' });
    await reportThreadEnd({ req, threadId: 2, turnId: 't2', outcome: 'failed' });

    expect(notices().map(({ clientNonce }) => clientNonce)).toEqual([
      'thread-notice:2:t1:completed',
      'thread-notice:2:t2:failed',
    ]);
  });

  it("tells nobody about a chat that isn't a thread", async () => {
    const { req, frogbot } = makeApp();

    await reportThreadEnd({ req, threadId: 3, turnId: 't1', outcome: 'completed' });

    expect(frogbot.create).not.toHaveBeenCalled();
    expect(promoteQueuedMessage).not.toHaveBeenCalled();
  });
});

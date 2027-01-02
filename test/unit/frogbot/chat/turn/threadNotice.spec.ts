import { beforeEach, describe, expect, it, vi } from 'vitest';

const { promoteQueuedMessage, row } = vi.hoisted(() => ({
  promoteQueuedMessage: vi.fn(),
  row: { ends: [] as ThreadEnd[] },
}));

vi.mock('../../../../../packages/frogbot/src/chat/turn/queue.js', () => ({ promoteQueuedMessage }));

vi.mock('../../../../../packages/frogbot/src/chat/turn/threadEnds.js', () => ({
  findThreadEnds: () => Promise.resolve(row.ends),
  removeThreadEnd: ({ turnId }: { turnId: string }) => {
    row.ends = row.ends.filter((end) => end.turnId !== turnId);

    return Promise.resolve();
  },
}));

import type { ThreadEnd } from '../../../../../packages/frogbot/src/chat/turn/threadEnds.js';
import { reportThreadEnds } from '../../../../../packages/frogbot/src/chat/turn/threadNotice.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

type Row = Record<string, unknown> & { id: string | number };

function makeApp({ working = [] }: { working?: Row[] } = {}) {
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

  const frogbot = {
    config: {
      admin: { user: 'users' },
      chat: { enabled: true, chatsSlug: 'chats', messagesSlug: 'messages' },
    },
    logger: { error: vi.fn() },
    findByID: vi.fn(({ id }: { id: string | number }) =>
      Promise.resolve([...chats, ...messages].find((row) => row.id === id) ?? null),
    ),
    find: vi.fn(() => Promise.resolve({ docs: working })),
    count: vi.fn(({ where }: { where: { id: { equals: string } } }) =>
      Promise.resolve({ totalDocs: messages.filter(({ id }) => id === where.id.equals).length }),
    ),
    create: vi.fn(({ data }: { data: Row }) => {
      if (messages.some(({ id }) => id === data.id)) return Promise.reject(new Error('taken'));

      created += 1;
      messages.push({ ...data, createdAt: `2026-12-30T00:00:0${created}.000Z` });

      return Promise.resolve(data);
    }),
  };

  const req = { frogbot, transactionID: null } as unknown as FrogBotRequest;

  (frogbot as unknown as { createRequest: () => Promise<FrogBotRequest> }).createRequest = () =>
    Promise.resolve(req);

  const notices = () => messages.filter((message) => message.chat === 1);

  return { req, frogbot, notices };
}

const done: ThreadEnd = { turnId: 't1', outcome: 'completed', replyId: 'm1' };

describe('reportThreadEnds', () => {
  beforeEach(() => {
    promoteQueuedMessage.mockReset().mockResolvedValue(undefined);
    row.ends = [];
  });

  it("queues one notice in the parent with the thread's final text, as the owner's code", async () => {
    const { req, notices } = makeApp();

    row.ends = [done];
    await reportThreadEnds({ req, threadId: 2 });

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
            text: 'Thread "Build it" (threadId 2) is done.\n\nIts last reply:\nBuilt.\n\nThis message comes from the thread, not the person.',
          },
        ],
      }),
    ]);
    expect(promoteQueuedMessage).toHaveBeenCalledExactlyOnceWith({ req, chatId: 1 });
    expect(row.ends).toEqual([]);
  });

  it('names the threads still working, so the parent waits for them', async () => {
    const { req, frogbot, notices } = makeApp({
      working: [{ id: 4, title: 'Web page' }, { id: 5 }],
    });

    row.ends = [done];
    await reportThreadEnds({ req, threadId: 2 });

    expect(notices()[0].parts).toEqual([
      {
        type: 'text',
        text: [
          'Thread "Build it" (threadId 2) is done.',
          'Its last reply:\nBuilt.',
          'Still working: "Web page" (threadId 4), (threadId 5). Each result comes to this chat by itself, so don\'t read those threads or do their jobs yourself. If your answer needs them, end your turn now.',
          'This message comes from the thread, not the person.',
        ].join('\n\n'),
      },
    ]);

    expect(frogbot.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          and: [
            { parentChat: { equals: 1 } },
            { kind: { equals: 'thread' } },
            { status: { equals: 'working' } },
            { id: { not_equals: 2 } },
          ],
        },
      }),
    );
  });

  it('keeps an end it could not save a message for, so it is tried again', async () => {
    const { req, frogbot, notices } = makeApp();

    row.ends = [done];
    frogbot.create.mockRejectedValueOnce(new Error('The database went away.'));
    await reportThreadEnds({ req, threadId: 2 });

    expect(row.ends).toEqual([done]);
    expect(frogbot.logger.error).toHaveBeenCalledOnce();

    await reportThreadEnds({ req, threadId: 2 });

    expect(row.ends).toEqual([]);
    expect(notices()).toHaveLength(1);
  });

  it('sends no reply text once the reply is deleted', async () => {
    const { req, notices } = makeApp();

    row.ends = [{ ...done, replyId: 'gone' }];
    await reportThreadEnds({ req, threadId: 2 });

    expect(JSON.stringify(notices()[0].parts)).not.toContain('Its last reply');
  });

  it('sends nothing for a repeat of the same end, even when the repeats run at once', async () => {
    const { req, notices } = makeApp();

    row.ends = [done];

    await Promise.all([
      reportThreadEnds({ req, threadId: 2 }),
      reportThreadEnds({ req, threadId: 2 }),
    ]);

    row.ends = [done];
    await reportThreadEnds({ req, threadId: 2 });

    expect(notices()).toHaveLength(1);
    expect(promoteQueuedMessage).toHaveBeenCalledOnce();
  });

  it('sends one notice per turn and outcome', async () => {
    const { req, notices } = makeApp();

    row.ends = [done, { turnId: 't2', outcome: 'failed' }];
    await reportThreadEnds({ req, threadId: 2 });

    expect(notices().map(({ clientNonce }) => clientNonce)).toEqual([
      'thread-notice:2:t1:completed',
      'thread-notice:2:t2:failed',
    ]);
  });

  it("tells nobody about a chat that isn't a thread", async () => {
    const { req, frogbot } = makeApp();

    row.ends = [done];
    await reportThreadEnds({ req, threadId: 3 });

    expect(frogbot.create).not.toHaveBeenCalled();
    expect(promoteQueuedMessage).not.toHaveBeenCalled();
  });
});

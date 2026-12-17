import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { UIMessage } from 'frogbot';
import { persistAssistantMessage, releaseTurn, resolveChatContext } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { generateChatTitle } from '../../packages/frogbot/dist/chat/title.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import {
  agentSlug,
  chatsSlug,
  lookupCalls,
  messagesSlug,
  modelPort,
  questionAgentSlug,
  usersSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

function userMessage(text: string, id: string): UIMessage {
  return { id, role: 'user', parts: [{ type: 'text', text }] };
}

describe('chat persistence: chat context', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let owner: Awaited<ReturnType<typeof createOwner>>;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname);
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    owner = await createOwner();
  });

  function createOwner() {
    return booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'owner@frogbot.local', password: 'frogbot-int-password' },
      overrideAccess: true,
    });
  }

  afterEach(() => {
    vi.restoreAllMocks();
    model.reset();
    lookupCalls.length = 0;
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function makeOwnerReq() {
    return booted.frogbot.createRequest({ user: { ...owner, collection: usersSlug } } as never);
  }

  async function startTurn(props: Parameters<typeof resolveChatContext>[0]) {
    const context = await resolveChatContext(props);

    if (context.status !== 'ready') {
      throw new Error(`Expected a ready turn, got '${context.status}'.`);
    }

    await releaseTurn({ req: props.req, claim: context.claim, state: 'idle' });

    return context;
  }

  async function countDocs(collection: string) {
    const [chats, messages] = await Promise.all([
      booted.frogbot.count({ collection: chatsSlug, overrideAccess: true }),
      booted.frogbot.count({ collection: messagesSlug, overrideAccess: true }),
    ]);

    return collection === chatsSlug ? chats.totalDocs : messages.totalDocs;
  }

  async function chatTitle(id: number | string) {
    const chat = (await booted.frogbot.findByID({
      collection: chatsSlug,
      id,
      depth: 0,
      overrideAccess: true,
    })) as { title?: string | null };

    return chat.title;
  }

  function assistantReply(id: string): UIMessage {
    return {
      id,
      role: 'assistant',
      parts: [{ type: 'text', text: 'They call to attract mates.' }],
    };
  }

  async function nameChat({ chatId, history }: { chatId: number | string; history: UIMessage[] }) {
    await generateChatTitle({
      req: await makeOwnerReq(),
      chatId,
      history,
      mainModel: 'test/gpt-4.1-mini',
      assistantMessage: assistantReply(`${chatId}-reply`),
    });
  }

  it('creates a chat, persists the user message, and returns it as history', async () => {
    const req = await makeOwnerReq();
    const result = await startTurn({
      req,
      agentSlug,
      incoming: [userMessage('Hello there', 'create-user')],
      tools: {},
    });

    expect(result.chatId).toBeDefined();

    const chat = (await booted.frogbot.findByID({
      collection: chatsSlug,
      id: result.chatId,
      depth: 0,
      overrideAccess: true,
    })) as { agent: string; user: number | string };

    expect(chat.agent).toBe(agentSlug);
    expect(chat.user).toBe(owner.id);

    expect(result.uiMessages).toHaveLength(1);
    expect(result.uiMessages[0].parts).toEqual([{ type: 'text', text: 'Hello there' }]);
  });

  it('creates and continues a chat with null ownership', async () => {
    const createReq = await booted.frogbot.createRequest({});
    const first = await startTurn({
      req: createReq,
      agentSlug,
      incoming: [userMessage('Anonymous first', 'anonymous-1')],
      tools: {},
    });

    const continueReq = await booted.frogbot.createRequest({});
    const second = await startTurn({
      req: continueReq,
      agentSlug,
      chatId: first.chatId,
      incoming: [userMessage('Anonymous second', 'anonymous-2')],
      tools: {},
    });

    const chat = (await booted.frogbot.findByID({
      collection: chatsSlug,
      id: first.chatId,
      depth: 0,
      overrideAccess: true,
    })) as { user: null };

    expect(chat.user).toBeNull();
    expect(second.chatId).toBe(first.chatId);
    expect(second.uiMessages).toHaveLength(2);
  });

  it('persists only the new message on follow-up turns and returns ordered history', async () => {
    const firstReq = await makeOwnerReq();
    const first = await startTurn({
      req: firstReq,
      agentSlug,
      incoming: [userMessage('First turn', 'follow-up-1')],
      tools: {},
    });

    const followUpReq = await makeOwnerReq();
    const followUp = await startTurn({
      req: followUpReq,
      agentSlug,
      chatId: first.chatId,
      incoming: [
        userMessage('Stale client message', 'follow-up-stale'),
        userMessage('Second turn', 'follow-up-2'),
      ],
      tools: {},
    });

    expect(followUp.chatId).toBe(first.chatId);
    expect(followUp.uiMessages).toHaveLength(2);
    expect(followUp.uiMessages[0].parts).toEqual([{ type: 'text', text: 'First turn' }]);
    expect(followUp.uiMessages[1].parts).toEqual([{ type: 'text', text: 'Second turn' }]);
  });

  async function lastMessageAt(id: number | string) {
    const chat = (await booted.frogbot.findByID({
      collection: chatsSlug,
      id,
      depth: 0,
      overrideAccess: true,
    })) as { lastMessageAt?: string | null };

    return chat.lastMessageAt;
  }

  async function setLastMessageAt(id: number | string, value: string) {
    await booted.frogbot.update({
      collection: chatsSlug,
      id,
      data: { lastMessageAt: value },
      overrideAccess: true,
    });
  }

  const dayAgo = () => new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  it('sets lastMessageAt on a new chat before any reply is saved', async () => {
    const req = await makeOwnerReq();
    const { chatId } = await startTurn({
      req,
      agentSlug,
      incoming: [userMessage('Fresh chat', 'recents-new')],
      tools: {},
    });

    expect(await lastMessageAt(chatId)).toEqual(expect.any(String));
  });

  it('bumps lastMessageAt when a follow-up user message is saved', async () => {
    const { chatId } = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      incoming: [userMessage('First', 'recents-follow-1')],
      tools: {},
    });

    await setLastMessageAt(chatId, dayAgo());

    const startedAt = Date.now();

    await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      chatId,
      incoming: [userMessage('Second', 'recents-follow-2')],
      tools: {},
    });

    expect(Date.parse((await lastMessageAt(chatId))!)).toBeGreaterThanOrEqual(startedAt);
  });

  it('leaves lastMessageAt unchanged when the user-message write fails', async () => {
    const req = await makeOwnerReq();
    const { chatId } = await startTurn({
      req,
      agentSlug,
      incoming: [userMessage('Question', 'recents-fail-user')],
      tools: {},
    });

    await persistAssistantMessage({ req, chatId, message: assistantReply('recents-fail-reply') });

    const before = dayAgo();

    await setLastMessageAt(chatId, before);

    await expect(
      resolveChatContext({
        req: await makeOwnerReq(),
        agentSlug,
        chatId,
        incoming: [userMessage('Overwrite the reply', 'recents-fail-reply')],
        tools: {},
      }),
    ).rejects.toMatchObject({ status: 400 });

    expect(Date.parse((await lastMessageAt(chatId))!)).toBe(Date.parse(before));
  });

  it('rejects a chat owned by another user', async () => {
    const req = await makeOwnerReq();
    const { chatId } = await startTurn({
      req,
      agentSlug,
      incoming: [userMessage('Mine', 'owner-message')],
      tools: {},
    });

    const intruder = (await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'intruder@frogbot.local', password: 'frogbot-int-password' },
      overrideAccess: true,
    })) as { id: number | string };

    const intruderReq = await booted.frogbot.createRequest({
      user: { ...intruder, collection: usersSlug },
    } as never);

    await expect(
      resolveChatContext({
        req: intruderReq,
        agentSlug,
        chatId,
        incoming: [userMessage('Gimme', 'intruder-message')],
        tools: {},
      }),
    ).rejects.toThrow();
  });

  it('rejects an anonymous caller without writing to an authenticated chat', async () => {
    const ownerReq = await makeOwnerReq();
    const { chatId } = await startTurn({
      req: ownerReq,
      agentSlug,
      incoming: [userMessage('Private', 'anonymous-bypass-owner')],
      tools: {},
    });

    const before = await booted.frogbot.count({
      collection: messagesSlug,
      where: { chat: { equals: chatId } },
      overrideAccess: true,
    });

    const anonymousReq = await booted.frogbot.createRequest({});

    await expect(
      resolveChatContext({
        req: anonymousReq,
        agentSlug,
        chatId,
        incoming: [userMessage('Injected', 'anonymous-bypass-attempt')],
        tools: {},
      }),
    ).rejects.toMatchObject({ status: 404 });

    const after = await booted.frogbot.count({
      collection: messagesSlug,
      where: { chat: { equals: chatId } },
      overrideAccess: true,
    });

    expect(after.totalDocs).toBe(before.totalDocs);
  });

  it.todo('anonymous caller vs. another anonymous caller chat');

  it('replaces an edited user message and truncates later history', async () => {
    const req = await makeOwnerReq();
    const { chatId } = await startTurn({
      req,
      agentSlug,
      incoming: [userMessage('Original question', 'edit-user-1')],
      tools: {},
    });

    await persistAssistantMessage({
      req,
      chatId,
      message: {
        id: 'edit-assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Original answer' }],
      },
    });

    const retryReq = await makeOwnerReq();
    const retry = await startTurn({
      req: retryReq,
      agentSlug,
      chatId,
      incoming: [userMessage('Corrected question', 'edit-user-1')],
      tools: {},
    });

    expect(retry.chatId).toBe(chatId);
    expect(retry.uiMessages).toHaveLength(1);
    expect(retry.uiMessages[0]).toMatchObject({
      id: 'edit-user-1',
      role: 'user',
      parts: [{ type: 'text', text: 'Corrected question' }],
    });

    const remaining = await booted.frogbot.count({
      collection: messagesSlug,
      where: { chat: { equals: chatId } },
      overrideAccess: true,
    });

    expect(remaining.totalDocs).toBe(1);
  });

  it('creates and continues an assistant message by UI message id', async () => {
    const req = await makeOwnerReq();
    const { chatId } = await startTurn({
      req,
      agentSlug,
      incoming: [userMessage('Start', 'assistant-start')],
      tools: {},
    });

    await persistAssistantMessage({
      req,
      chatId,
      message: {
        id: 'assistant-portable-id',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Partial' }],
        metadata: {
          usage: { inputTokens: 2, outputTokens: 1, totalTokens: 3, model: 'openai/test' },
        },
      },
    });

    await persistAssistantMessage({
      req,
      chatId,
      message: {
        id: 'assistant-portable-id',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Complete' }],
      },
    });

    const stored = (await booted.frogbot.findByID({
      collection: messagesSlug,
      id: 'assistant-portable-id',
      depth: 0,
      overrideAccess: true,
    })) as { id: string; parts: UIMessage['parts']; usage?: { totalTokens?: number } };

    expect(stored.id).toBe('assistant-portable-id');
    expect(stored.parts).toEqual([{ type: 'text', text: 'Complete' }]);
    expect(stored.usage?.totalTokens).toBe(3);

    const chat = (await booted.frogbot.findByID({
      collection: chatsSlug,
      id: chatId,
      depth: 0,
      overrideAccess: true,
    })) as { lastMessageAt?: string };

    expect(chat.lastMessageAt).toBeDefined();
  });

  it('names a chat once and preserves an existing title', async () => {
    const req = await makeOwnerReq();
    const originalGenerateText = req.frogbot.generateText;
    req.frogbot.generateText = vi.fn().mockResolvedValue({ text: 'Nighttime Frog Songs' }) as never;
    const first = await startTurn({
      req,
      agentSlug,
      incoming: [userMessage('Why do frogs sing at night?', 'title-user-1')],
      tools: {},
    });

    const assistant: UIMessage = {
      id: 'title-assistant-1',
      role: 'assistant',
      parts: [{ type: 'text', text: 'They call to attract mates.' }],
    };

    await persistAssistantMessage({
      req,
      chatId: first.chatId,
      message: assistant,
    });

    await generateChatTitle({
      req,
      chatId: first.chatId,
      history: first.uiMessages,
      mainModel: 'test/gpt-4.1-mini',
      assistantMessage: assistant,
    });

    const titled = (await booted.frogbot.findByID({
      collection: chatsSlug,
      id: first.chatId,
      depth: 0,
      overrideAccess: true,
    })) as { title?: string | null };

    expect(titled.title).toBe('Nighttime Frog Songs');

    await generateChatTitle({
      req,
      chatId: first.chatId,
      history: [...first.uiMessages, assistant, userMessage('And when?', 'title-user-2')],
      mainModel: 'test/gpt-4.1-mini',
      assistantMessage: { ...assistant, id: 'title-assistant-2' },
    });

    const named = (await booted.frogbot.findByID({
      collection: chatsSlug,
      id: first.chatId,
      depth: 0,
      overrideAccess: true,
    })) as { title?: string | null };

    expect(named.title).toBe('Nighttime Frog Songs');

    await booted.frogbot.update({
      collection: chatsSlug,
      id: first.chatId,
      data: { title: 'My Frog Notes' },
      overrideAccess: true,
    });

    await generateChatTitle({
      req,
      chatId: first.chatId,
      history: [userMessage('Fresh first prompt', 'title-user-3')],
      mainModel: 'test/gpt-4.1-mini',
      assistantMessage: { ...assistant, id: 'title-assistant-3' },
    });

    const renamed = (await booted.frogbot.findByID({
      collection: chatsSlug,
      id: first.chatId,
      depth: 0,
      overrideAccess: true,
    })) as { title?: string | null };

    expect(renamed.title).toBe('My Frog Notes');

    req.frogbot.generateText = originalGenerateText;
  });

  it('saves the first user message as the title of a new chat before any reply', async () => {
    const { chatId } = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      incoming: [userMessage('  Why do frogs sing at night?  ', 'placeholder-new')],
      tools: {},
    });

    expect(await chatTitle(chatId)).toBe('Why do frogs sing at night?');
  });

  it('cuts a long first message to a 48-character title ending in an ellipsis', async () => {
    const text = 'How do frogs survive the winter under the ice of frozen ponds?';

    const { chatId } = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      incoming: [userMessage(text, 'placeholder-long')],
      tools: {},
    });

    const title = await chatTitle(chatId);

    expect(title).toBe('How do frogs survive the winter under the ice o…');
    expect(title).toHaveLength(48);
  });

  it('creates an untitled chat when the first message has no text', async () => {
    const image = { type: 'file', mediaType: 'image/png', url: 'https://files.test/frog.png' };

    const { chatId } = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      incoming: [{ id: 'placeholder-image', role: 'user', parts: [image] } as UIMessage],
      tools: {},
    });

    expect(await chatTitle(chatId)).toBeFalsy();
  });

  it('replaces the placeholder with the generated title', async () => {
    vi.spyOn(booted.frogbot, 'generateText').mockResolvedValue({ text: 'Singing Frogs' } as never);

    const first = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      incoming: [userMessage('Why do frogs sing at night?', 'placeholder-generated')],
      tools: {},
    });

    await nameChat({ chatId: first.chatId, history: first.uiMessages });

    expect(await chatTitle(first.chatId)).toBe('Singing Frogs');
  });

  it('keeps the placeholder when title generation fails', async () => {
    vi.spyOn(booted.frogbot, 'generateText').mockRejectedValue(new Error('upstream failed'));

    const first = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      incoming: [userMessage('Why do frogs sing at night?', 'placeholder-failed')],
      tools: {},
    });

    await nameChat({ chatId: first.chatId, history: first.uiMessages });

    expect(await chatTitle(first.chatId)).toBe('Why do frogs sing at night?');
  });

  it('keeps a rename made before title generation starts', async () => {
    vi.spyOn(booted.frogbot, 'generateText').mockResolvedValue({ text: 'Singing Frogs' } as never);

    const first = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      incoming: [userMessage('Why do frogs sing at night?', 'placeholder-renamed')],
      tools: {},
    });

    await booted.frogbot.update({
      collection: chatsSlug,
      id: first.chatId,
      data: { title: 'My Frog Notes' },
      overrideAccess: true,
    });

    await nameChat({ chatId: first.chatId, history: first.uiMessages });

    expect(await chatTitle(first.chatId)).toBe('My Frog Notes');
  });

  it('keeps a rename made while the title is being generated', async () => {
    const first = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      incoming: [userMessage('Why do frogs sing at night?', 'placeholder-racing')],
      tools: {},
    });

    vi.spyOn(booted.frogbot, 'generateText').mockImplementation(async () => {
      await booted.frogbot.update({
        collection: chatsSlug,
        id: first.chatId,
        data: { title: 'My Frog Notes' },
        overrideAccess: true,
      });

      return { text: 'Singing Frogs' } as never;
    });

    await nameChat({ chatId: first.chatId, history: first.uiMessages });

    expect(await chatTitle(first.chatId)).toBe('My Frog Notes');
  });

  it('replaces a rename that exactly matches the placeholder text', async () => {
    vi.spyOn(booted.frogbot, 'generateText').mockResolvedValue({ text: 'Singing Frogs' } as never);

    const first = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      incoming: [userMessage('Why do frogs sing at night?', 'placeholder-same-rename')],
      tools: {},
    });

    await booted.frogbot.update({
      collection: chatsSlug,
      id: first.chatId,
      data: { title: 'Why do frogs sing at night?' },
      overrideAccess: true,
    });

    await nameChat({ chatId: first.chatId, history: first.uiMessages });

    expect(await chatTitle(first.chatId)).toBe('Singing Frogs');
  });

  it('keeps the old placeholder when the first message is edited after generation failed', async () => {
    const generateText = vi
      .spyOn(booted.frogbot, 'generateText')
      .mockRejectedValue(new Error('upstream failed'));

    const first = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      incoming: [userMessage('Original question', 'placeholder-edit')],
      tools: {},
    });

    await nameChat({ chatId: first.chatId, history: first.uiMessages });

    await persistAssistantMessage({
      req: await makeOwnerReq(),
      chatId: first.chatId,
      message: assistantReply('placeholder-edit-reply'),
    });

    const edited = await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      chatId: first.chatId,
      incoming: [userMessage('Corrected question', 'placeholder-edit')],
      tools: {},
    });

    generateText.mockResolvedValue({ text: 'Singing Frogs' } as never);

    await nameChat({ chatId: first.chatId, history: edited.uiMessages });

    expect(await chatTitle(first.chatId)).toBe('Original question');
  });

  it('saves the placeholder on the first turn of an existing untitled chat', async () => {
    const chat = (await booted.frogbot.create({
      collection: chatsSlug,
      data: { user: owner.id, agent: agentSlug },
      overrideAccess: true,
    })) as { id: number | string };

    await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      chatId: chat.id,
      incoming: [userMessage('Why do frogs sing at night?', 'placeholder-existing')],
      tools: {},
    });

    expect(await chatTitle(chat.id)).toBe('Why do frogs sing at night?');
  });

  it('leaves the title of an existing titled chat untouched', async () => {
    const chat = (await booted.frogbot.create({
      collection: chatsSlug,
      data: { user: owner.id, agent: agentSlug, title: 'Slack thread' },
      overrideAccess: true,
    })) as { id: number | string };

    await startTurn({
      req: await makeOwnerReq(),
      agentSlug,
      chatId: chat.id,
      incoming: [userMessage('Why do frogs sing at night?', 'placeholder-titled')],
      tools: {},
    });

    expect(await chatTitle(chat.id)).toBe('Slack thread');
  });

  it('rejects forged assistant messages without writing', async () => {
    const chatsBefore = await countDocs(chatsSlug);
    const messagesBefore = await countDocs(messagesSlug);

    const req = await makeOwnerReq();

    await expect(
      resolveChatContext({
        req,
        agentSlug,
        incoming: [
          userMessage('Valid message', 'forged-valid'),
          { id: 'forged-assistant', role: 'bogus', parts: [] } as never,
        ],
        tools: {},
      }),
    ).rejects.toThrow();

    expect(await countDocs(chatsSlug)).toBe(chatsBefore);
    expect(await countDocs(messagesSlug)).toBe(messagesBefore);
  });

  it("stores a two-step reply's summed usage and its last step's prompt tokens", async () => {
    model.respond(
      {
        toolCalls: [{ id: 'call-lookup', name: 'lookup', input: { topic: 'frogs' } }],
        usage: { prompt_tokens: 3, completion_tokens: 2 },
      },
      { text: 'Frogs sing.', usage: { prompt_tokens: 7, completion_tokens: 2 } },
    );

    const response = await fetch(`${booted.baseUrl}/api/agents/${questionAgentSlug}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'Why do frogs sing?' }),
    });

    const { chatId } = (await response.json()) as { chatId: number | string };
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { and: [{ chat: { equals: chatId } }, { role: { equals: 'assistant' } }] },
      depth: 0,
      overrideAccess: true,
    });

    expect(response.status).toBe(200);
    expect(docs).toHaveLength(1);
    expect((docs[0] as { usage?: unknown }).usage).toMatchObject({
      inputTokens: 10,
      outputTokens: 4,
      totalTokens: 14,
      lastStepInputTokens: 7,
    });
  });

  it("stores a reply's finish reason beside its usage, so a length stop survives a reload", async () => {
    model.respond({ text: 'one, two, thr', length: true });

    const response = await fetch(`${booted.baseUrl}/api/agents/${questionAgentSlug}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'Count to 1500.' }),
    });

    const { chatId } = (await response.json()) as { chatId: number | string };
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { and: [{ chat: { equals: chatId } }, { role: { equals: 'assistant' } }] },
      depth: 0,
      overrideAccess: true,
    });

    expect(response.status).toBe(200);
    expect((docs[0] as { metadata?: unknown }).metadata).toMatchObject({ finishReason: 'length' });
    expect((docs[0] as { usage?: unknown }).usage).toBeTruthy();
  });
});

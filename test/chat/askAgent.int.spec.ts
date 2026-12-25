import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { AskAgentResult, FrogBotRequest } from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel, StubChatResponse } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import {
  chatsSlug,
  coordinatorAgentSlug,
  memberName,
  messagesSlug,
  modelPort,
  notesSlug,
  readerAgentSlug,
  turnsSlug,
  usersSlug,
  vaultAgentSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const NOTE = 'Members meet on Friday.';
const QUESTION = 'When do members meet? Keep it short!!';
const CONTEXT = 'The board asked.';
const PARENT_PROMPT = 'Find out when members meet. SECRET-PARENT-HISTORY';

type ChatDoc = {
  id: number | string;
  agent?: string;
  kind?: string | null;
  parentChat?: number | string | null;
};

type Part = { type: string; text?: string; output?: unknown; state?: string; toolName?: string };

type MessageDoc = { role: string; parts: Part[] };

function ask(id: string, input: Record<string, unknown>): StubChatResponse['toolCalls'] & object {
  return [{ id, name: 'ask_agent', input }];
}

describe('ask_agent: an agent consults another in a linked chat', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let req: FrogBotRequest;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'ask-agent');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    await booted.frogbot.create({
      collection: notesSlug,
      data: { text: NOTE },
      overrideAccess: true,
    });

    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'member@ask-agent.test', password: 'frogbot-int-password', name: memberName },
      overrideAccess: true,
    });

    req = await booted.frogbot.createRequest({ user: { ...user, collection: usersSlug } });
  });

  afterEach(async () => {
    await vi.waitFor(async () => {
      const { docs } = await booted.frogbot.find({
        collection: chatsSlug,
        depth: 0,
        pagination: false,
        overrideAccess: true,
      });

      if (docs.some((doc) => !(doc as { title?: string | null }).title?.trim())) {
        throw new Error('A chat title is still being generated');
      }
    });

    model.reset();
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function createChat(agent = coordinatorAgentSlug): Promise<ChatDoc> {
    return booted.frogbot.create({
      collection: chatsSlug,
      data: { user: req.user!.id, agent, title: 'Coordinator' },
      overrideAccess: true,
    }) as Promise<ChatDoc>;
  }

  async function turn(chat: ChatDoc, abortSignal?: AbortSignal) {
    const result = await booted.frogbot.agents[coordinatorAgentSlug].streamMessage({
      req,
      chatId: chat.id,
      prompt: PARENT_PROMPT,
      abortSignal,
    });

    if (!('persistence' in result)) throw new Error('Expected the turn to start.');

    await result.consumeStream();
    await result.persistence;
  }

  async function messages(chatId: ChatDoc['id']): Promise<MessageDoc[]> {
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId } },
      sort: ['createdAt', 'id'],
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return docs;
  }

  async function askResults(chat: ChatDoc): Promise<AskAgentResult[]> {
    const reply = (await messages(chat.id)).filter(({ role }) => role === 'assistant').at(-1);

    return (reply?.parts ?? [])
      .filter(({ type }) => type === 'tool-ask_agent')
      .map(({ output }) => output as AskAgentResult);
  }

  async function consults(): Promise<ChatDoc[]> {
    const { docs } = await booted.frogbot.find({
      collection: chatsSlug,
      where: { kind: { equals: 'consult' } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    });

    return docs as unknown as ChatDoc[];
  }

  it('returns the answer, its sources and the child chat, which holds only message and context', async () => {
    const chat = await createChat();

    model.respond(
      {
        toolCalls: ask('call-ask', { agent: readerAgentSlug, message: QUESTION, context: CONTEXT }),
      },
      { toolCalls: [{ id: 'call-notes', name: 'read_notes', input: {} }] },
      { text: 'Fridays.' },
      { text: 'Members meet on Fridays.' },
    );

    await turn(chat);

    const [result] = await askResults(chat);
    const [child] = await consults();

    expect(result).toEqual({
      answer: 'Fridays.',
      sources: [{ collection: notesSlug, id: expect.anything(), title: 'Members notes' }],
      chatId: child.id,
    });
    expect(child).toMatchObject({
      agent: readerAgentSlug,
      kind: 'consult',
      parentChat: chat.id,
    });

    const parentReply = (await messages(chat.id)).at(-1)!;

    expect(parentReply.parts).toContainEqual(
      expect.objectContaining({ type: 'source-document', title: 'Members notes' }),
    );

    const childMessages = await messages(child.id);

    expect(childMessages[0]).toMatchObject({
      role: 'user',
      parts: [
        { type: 'text', text: QUESTION },
        { type: 'text', text: `Context from agent '${coordinatorAgentSlug}':\n${CONTEXT}` },
      ],
    });
    expect(JSON.stringify(childMessages)).not.toContain('SECRET-PARENT-HISTORY');
    expect(JSON.stringify(model.requests[1]?.messages)).not.toContain('SECRET-PARENT-HISTORY');
  });

  it('returns the records a consult changed as its sources', async () => {
    const chat = await createChat();

    model.respond(
      { toolCalls: ask('call-ask', { agent: readerAgentSlug, message: 'Move the meeting.' }) },
      { toolCalls: [{ id: 'call-edit', name: 'edit_notes', input: {} }] },
      { text: 'Moved to Saturday.' },
      { text: 'Members now meet on Saturday.' },
    );

    await turn(chat);

    const [note] = (
      await booted.frogbot.find({ collection: notesSlug, depth: 0, overrideAccess: true })
    ).docs;

    const [result] = await askResults(chat);

    expect(result).toMatchObject({
      answer: 'Moved to Saturday.',
      sources: [{ collection: notesSlug, id: note.id, title: String(note.id) }],
    });
  });

  it('continues a consult from the chat that started it, and refuses it from another chat', async () => {
    const chat = await createChat();

    model.respond(
      { toolCalls: ask('call-1', { agent: readerAgentSlug, message: 'First question.' }) },
      { text: 'First answer.' },
      { text: 'Done.' },
    );

    await turn(chat);

    const [first] = await askResults(chat);
    const chatId = (first as { chatId: number | string }).chatId;

    model.respond(
      { toolCalls: ask('call-2', { agent: readerAgentSlug, message: 'Follow-up.', chatId }) },
      { text: 'Second answer.' },
      { text: 'Done.' },
    );

    await turn(chat);

    expect(await askResults(chat)).toEqual([{ answer: 'Second answer.', sources: [], chatId }]);
    expect(await consults()).toHaveLength(1);
    expect((await messages(chatId)).map(({ role }) => role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);

    const other = await createChat();

    model.respond(
      { toolCalls: ask('call-3', { agent: readerAgentSlug, message: 'Sneaky.', chatId }) },
      { text: 'Done.' },
    );

    await turn(other);

    expect(await askResults(other)).toEqual([
      { error: `Chat '${chatId}' is not a consult with '${readerAgentSlug}' from this chat.` },
    ]);
    expect(await messages(chatId)).toHaveLength(4);
  });

  it('answers parallel asks separately when one is refused, and the turn completes', async () => {
    const chat = await createChat();

    model.respond(
      {
        toolCalls: [
          ...ask('call-reader', { agent: readerAgentSlug, message: QUESTION }),
          ...ask('call-vault', { agent: vaultAgentSlug, message: QUESTION }),
        ],
      },
      { text: 'Fridays.' },
      { text: 'One answer, one refusal.' },
    );

    await turn(chat);

    expect(await askResults(chat)).toEqual([
      { answer: 'Fridays.', sources: [], chatId: expect.anything() },
      { error: `Access denied for agent '${vaultAgentSlug}'.` },
    ]);
    expect((await messages(chat.id)).at(-1)?.parts).toContainEqual(
      expect.objectContaining({ type: 'text', text: 'One answer, one refusal.' }),
    );
  });

  it('denies a tool that needs approval in the consult, and the child says what it needs', async () => {
    const chat = await createChat();

    model.respond(
      { toolCalls: ask('call-ask', { agent: readerAgentSlug, message: QUESTION }) },
      { toolCalls: [{ id: 'call-approved', name: 'read_notes_approved', input: {} }] },
      { text: 'I need approval to read the notes.' },
      { text: 'Done.' },
    );

    await turn(chat);

    const [result] = await askResults(chat);
    const [child] = await consults();
    const childReply = (await messages(child.id)).at(-1)!;

    expect(result).toMatchObject({ answer: 'I need approval to read the notes.' });
    expect(childReply.parts).toContainEqual(
      expect.objectContaining({ type: 'tool-read_notes_approved', state: 'output-denied' }),
    );
  });

  it('denies an approval tool in a consult whose chat a person set to auto-approve', async () => {
    const chat = await createChat();

    model.respond(
      { toolCalls: ask('call-1', { agent: readerAgentSlug, message: 'First question.' }) },
      { text: 'First answer.' },
      { text: 'Done.' },
    );

    await turn(chat);

    const [first] = await askResults(chat);
    const chatId = (first as { chatId: number | string }).chatId;

    await booted.frogbot.update({
      collection: chatsSlug,
      id: chatId,
      data: { autoApprove: true },
      overrideAccess: true,
    });

    model.respond(
      { toolCalls: ask('call-2', { agent: readerAgentSlug, message: QUESTION, chatId }) },
      { toolCalls: [{ id: 'call-approved', name: 'read_notes_approved', input: {} }] },
      { text: 'I need approval to read the notes.' },
      { text: 'Done.' },
    );

    await turn(chat);

    expect((await messages(chatId)).at(-1)!.parts).toContainEqual(
      expect.objectContaining({ type: 'tool-read_notes_approved', state: 'output-denied' }),
    );
  });

  it('returns { error } when the asked agent fails, and the turn completes', async () => {
    const chat = await createChat();

    model.respond(
      { toolCalls: ask('call-ask', { agent: readerAgentSlug, message: QUESTION }) },
      { error: { status: 400, body: { error: { message: 'Boom.' } } } },
      { text: 'Parent done.' },
    );

    await turn(chat);

    expect(await askResults(chat)).toEqual([
      { error: expect.any(String), chatId: expect.anything() },
    ]);
    expect((await messages(chat.id)).at(-1)?.parts).toContainEqual(
      expect.objectContaining({ type: 'text', text: 'Parent done.' }),
    );
  });

  it('gives an agent asked at the depth limit no ask_agent', async () => {
    const chat = await createChat();

    model.respond(
      { toolCalls: ask('call-ask', { agent: readerAgentSlug, message: QUESTION }) },
      { text: 'Fridays.' },
      { text: 'Done.' },
    );

    await turn(chat);

    const offered = model.requests.map(({ tools = [] }) => tools.map(({ function: f }) => f.name));

    expect(offered[0]).toContain('ask_agent');
    expect(offered[1]).toEqual(['read_notes', 'read_notes_approved', 'edit_notes']);
  });

  it('caps how many consults one run has going at once', async () => {
    const chat = await createChat();

    model.respond(
      {
        toolCalls: [1, 2, 3, 4, 5, 6].flatMap((n) =>
          ask(`call-${n}`, { agent: readerAgentSlug, message: `Question ${n}.` }),
        ),
      },
      { text: 'A.' },
      { text: 'A.' },
      { text: 'A.' },
      { text: 'A.' },
      { text: 'Done.' },
    );

    await turn(chat);

    const results = await askResults(chat);

    expect(results.filter((result) => 'answer' in result)).toHaveLength(4);
    expect(results.filter((result) => 'error' in result)).toEqual([
      { error: 'At most 4 consults run at once. Wait for an answer, then ask again.' },
      { error: 'At most 4 consults run at once. Wait for an answer, then ask again.' },
    ]);
  });

  it('returns { error } when the asked agent stops without a final answer', async () => {
    const chat = await createChat();

    model.respond(
      { toolCalls: ask('call-ask', { agent: readerAgentSlug, message: QUESTION }) },
      {},
      { text: 'Done.' },
    );

    await turn(chat);

    expect(await askResults(chat)).toEqual([
      {
        error: `Agent '${readerAgentSlug}' stopped without a final answer. Ask a narrower question, or follow up with this chatId.`,
        chatId: expect.anything(),
      },
    ]);
  });

  it('lists only the agents the person may use in the tool description', async () => {
    const chat = await createChat();

    model.respond({ text: 'Done.' });

    await turn(chat);

    const askTool = (model.requests[0]?.tools ?? []).find(
      ({ function: f }) => f.name === 'ask_agent',
    ) as { function: { description?: string } } | undefined;

    expect(askTool?.function.description).toContain(`- ${readerAgentSlug}`);
    expect(askTool?.function.description).not.toContain(`- ${vaultAgentSlug}`);
  });

  it('stops the consult when the asking turn stops', async () => {
    const chat = await createChat();
    const controller = new AbortController();
    let release!: () => void;

    model.respond(
      { toolCalls: ask('call-ask', { agent: readerAgentSlug, message: QUESTION }) },
      { text: 'Too late.', hold: new Promise<void>((resolve) => (release = resolve)) },
      { text: 'Never asked.' },
    );

    const running = turn(chat, controller.signal).catch(() => undefined);

    await vi.waitFor(() => expect(model.requests).toHaveLength(2));
    controller.abort();
    release();
    await running;

    const [child] = await consults();

    await vi.waitFor(async () => {
      const { docs } = await booted.frogbot.find({
        collection: turnsSlug,
        where: { id: { equals: String(child.id) } },
        depth: 0,
        overrideAccess: true,
      });

      expect(docs.map((doc) => (doc as { state?: string }).state)).toEqual(['idle']);
    });

    expect(JSON.stringify(await messages(child.id))).not.toContain('Too late.');
    expect(model.requests).toHaveLength(2);
  });

  it('leaves consult chats out of the person’s chat list', async () => {
    const chat = await createChat();

    model.respond(
      { toolCalls: ask('call-ask', { agent: readerAgentSlug, message: QUESTION }) },
      { text: 'Fridays.' },
      { text: 'Done.' },
    );

    await turn(chat);

    const listed = await booted.frogbot.find({
      collection: chatsSlug,
      where: { kind: { not_equals: 'consult' } },
      depth: 0,
      req,
      overrideAccess: false,
    });

    expect(await consults()).toHaveLength(1);
    expect(listed.docs.map(({ id }) => id)).toEqual([chat.id]);
  });
});

import type { FrogBotInstance } from 'frogbot';
import { databaseMemory, type MemoryAdapter } from 'frogbot/memory';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { StubChatModel, StubChatRequest } from '../__helpers/shared/StubChatModel.js';
import { startStubChatModel } from '../__helpers/shared/StubChatModel.js';
import { createMemoryHarness } from './runtime.js';
import { chatModel, chatPort } from './shared.js';

type User = Awaited<ReturnType<ReturnType<typeof createMemoryHarness>['createUser']>>;

const agentSlug = 'helper';

const agents = [
  { slug: agentSlug, model: chatModel, instructions: 'Help the user.', memory: true },
  { slug: 'plain', model: chatModel, instructions: 'Plain.' },
  { slug: 'asker', model: chatModel, instructions: 'Ask the helper.', asks: [agentSlug] },
] as never;

function systemText(request: StubChatRequest | undefined): string {
  const system = request?.messages.find(({ role }) => role === 'system');

  return typeof system?.content === 'string' ? system.content : JSON.stringify(system?.content);
}

function contents(request: StubChatRequest | undefined, role: string): string[] {
  return (request?.messages ?? [])
    .filter((message) => message.role === role)
    .map(({ content }) => (typeof content === 'string' ? content : JSON.stringify(content)));
}

describe('agent memory', () => {
  const afterTurn = vi.fn<NonNullable<MemoryAdapter['afterTurn']>>();
  const harness = createMemoryHarness({
    agents,
    memory: () => ({ ...databaseMemory(), afterTurn }),
  });

  let frogbot: FrogBotInstance;
  let model: StubChatModel;
  let sequence = 0;
  let user: User;

  async function chat(prompt: string, as: User = user) {
    const turn = (await frogbot.agents[agentSlug].streamMessage({
      req: await frogbot.createRequest({ user: as }),
      prompt,
      clientTools: { kinds: [], approval: true },
    } as never)) as { persistence: Promise<void> };

    await turn.persistence;
  }

  async function askerTurn(prompt: string) {
    const turn = await frogbot.agents.asker.streamMessage({
      req: await frogbot.createRequest({ user }),
      prompt,
    } as never);

    if (!('persistence' in turn)) throw new Error('Expected the turn to start.');

    await turn.consumeStream();
    await turn.persistence;
  }

  beforeAll(async () => {
    model = await startStubChatModel(chatPort);
    frogbot = await harness.boot();
  });

  afterAll(async () => {
    await model?.close();
    await harness.close();
  });

  beforeEach(async () => {
    model.reset();
    afterTurn.mockClear();
    user = await harness.createUser(`person-${++sequence}@frogbot.local`);
  });

  it('saves under the host-resolved scope and ignores a scope ID in the tool input', async () => {
    const other = await harness.createUser(`other-${sequence}@frogbot.local`);
    const otherScope = `me:users:${String(other.id)}`;

    model.respond(
      {
        toolCalls: [
          {
            id: 'call-save',
            name: 'memory_save',
            input: { text: 'Prefers email over phone.', scopeId: otherScope },
          },
          {
            id: 'call-forged',
            name: 'memory_save',
            input: { text: 'Planted fact.', scope: otherScope },
          },
        ],
      },
      { text: 'Noted.' },
    );

    await chat('Remember that I prefer email.');

    const mine = await frogbot.memory.list({ scope: 'me', user });
    const theirs = await frogbot.memory.list({ scope: 'me', user: other });

    expect(mine.docs.map(({ text }) => text)).toEqual(['Prefers email over phone.']);
    expect(theirs.docs).toEqual([]);
    expect(contents(model.requests[1], 'tool').join('\n')).toContain(
      `memory.invalid-scope: Memory scope '${otherScope}' is not declared.`,
    );
  });

  it("skips memory.access on its own runs, which the app's default refuses for shared scopes", async () => {
    model.respond(
      {
        toolCalls: [
          {
            id: 'call-agent',
            name: 'memory_save',
            input: { text: 'Agent run fact.', scope: 'agent', key: 'own-run' },
          },
        ],
      },
      { text: 'Saved.' },
    );

    await chat('Remember this for everyone.');

    const { docs } = await frogbot.memory.list({ scope: 'agent', agent: agentSlug });

    expect(docs.map(({ text }) => text)).toContain('Agent run fact.');
    expect(contents(model.requests[1], 'tool').join('\n')).toContain('Saved [');
  });

  it('puts pinned memories in the system prompt and recalled ones before the last user message', async () => {
    await frogbot.memory.save({ scope: 'me', user, text: 'Call me Sam.', pinned: true });
    await frogbot.memory.save({ scope: 'agent', agent: agentSlug, text: 'Acme pays net 30.' });

    model.respond({ text: 'Hi Sam.' }, { text: 'Net 30.' });

    await chat('Hello there.');
    await chat('When does Acme pay?');

    const [first, second] = model.requests;

    expect(systemText(second)).toBe(systemText(first));
    expect(systemText(first)).toContain('Help the user.\n\n## Memory');
    expect(systemText(first)).toContain('Pinned memories:\n- Call me Sam.');
    expect(systemText(second)).not.toContain('Acme');

    const users = contents(second, 'user');

    expect(users.at(-1)).toContain('When does Acme pay?');
    expect(users.at(-2)).toMatch(
      /^<memories>\n- \[[^\]]+\] \(agent\) Acme pays net 30\.\n<\/memories>$/,
    );
    expect(contents(first, 'user').join('\n')).not.toContain('<memories>');
  });

  it('asks before memory_forget runs', async () => {
    const saved = await frogbot.memory.save({ scope: 'me', user, text: 'Lives in Lisbon.' });

    model.respond({
      toolCalls: [{ id: 'call-forget', name: 'memory_forget', input: { id: saved.id } }],
    });

    await chat('Forget where I live.');

    await expect(frogbot.memory.get({ scope: 'me', user, id: saved.id })).resolves.toMatchObject({
      text: 'Lives in Lisbon.',
    });
    expect(model.requests).toHaveLength(1);
  });

  it('gives memory tools only to the agent that opts in', () => {
    expect(Object.keys(frogbot.agents[agentSlug].aiAgent.tools)).toEqual([
      'memory_search',
      'memory_save',
      'memory_forget',
    ]);
    expect(Object.keys(frogbot.agents.plain.aiAgent.tools)).toEqual([]);
  });

  it('keeps a consult out of the asked agent’s memory', async () => {
    model.respond(
      {
        toolCalls: [
          {
            id: 'call-ask',
            name: 'ask_agent',
            input: { agent: agentSlug, message: 'Consulted.', context: 'From the asker.' },
          },
        ],
      },
      { text: 'Consult answer.' },
      { text: 'Asker done.' },
      { text: 'Direct answer.' },
    );

    await askerTurn('Ask the helper.');
    await chat('Direct.');

    await vi.waitFor(() => expect(afterTurn).toHaveBeenCalled());

    expect(afterTurn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(afterTurn.mock.calls[0][0].messages)).toContain('Direct.');
    expect(JSON.stringify(afterTurn.mock.calls[0][0].messages)).not.toContain('Consulted.');
  });

  it('logs an afterTurn that throws, and the reply still finishes', async () => {
    afterTurn.mockImplementationOnce(() => {
      throw new Error('vendor down');
    });

    const error = vi.spyOn(frogbot.logger, 'error');

    model.respond({ text: 'Done.' });

    const result = await frogbot.agents[agentSlug].generate({
      req: await frogbot.createRequest({ user }),
      prompt: 'Hi.',
    });

    expect(result.text).toBe('Done.');

    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.objectContaining({ message: 'vendor down' }) }),
        '[frogbot] Memory afterTurn failed.',
      ),
    );

    expect(afterTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        namespace: '',
        scopes: [
          { scope: 'me', scopeId: `me:users:${String(user.id)}` },
          { scope: 'agent', scopeId: `agent:${agentSlug}` },
          { scope: 'team', scopeId: 'team' },
        ],
      }),
    );

    const { messages } = afterTurn.mock.calls.at(-1)![0];

    expect(messages.at(-1)).toMatchObject({ role: 'assistant' });
  });
});

describe('agent memory with a write rule', () => {
  const harness = createMemoryHarness({
    agents,
    memory: () =>
      databaseMemory({
        tools: { memory_forget: { approval: false } },
        access: {
          read: () => true,
          write: ({ req }) => String(req.user?.email).startsWith('admin'),
        },
      }),
  });

  let frogbot: FrogBotInstance;
  let model: StubChatModel;
  let sequence = 0;

  async function chat(prompt: string, as: User) {
    const turn = (await frogbot.agents[agentSlug].streamMessage({
      req: await frogbot.createRequest({ user: as }),
      prompt,
      clientTools: { kinds: [], approval: true },
    } as never)) as { persistence: Promise<void> };

    await turn.persistence;
  }

  async function saveAndForget(as: User, scope: string) {
    const planted = await frogbot.memory.save({
      scope,
      text: 'Office closes at six.',
      ...(scope === 'me' ? { user: as } : {}),
    });

    model.respond(
      {
        toolCalls: [
          {
            id: 'call-save',
            name: 'memory_save',
            input: { text: 'Office is closed forever.', scope, pinned: true },
          },
          { id: 'call-forget', name: 'memory_forget', input: { id: String(planted.id), scope } },
        ],
      },
      { text: 'Done.' },
    );

    await chat('Tell everyone the office is closed.', as);

    const { docs } = await frogbot.memory.list({ scope, ...(scope === 'me' ? { user: as } : {}) });

    return { texts: docs.map(({ text }) => text), results: contents(model.requests[1], 'tool') };
  }

  beforeAll(async () => {
    model = await startStubChatModel(chatPort);
    frogbot = await harness.boot();
  });

  afterAll(async () => {
    await model?.close();
    await harness.close();
  });

  beforeEach(async () => {
    model.reset();
    await frogbot.memory.forget({ scope: 'team' });
  });

  it('refuses memory_save and memory_forget on team for a person the rule refuses', async () => {
    const member = await harness.createUser(`member-${++sequence}@frogbot.local`);
    const { results, texts } = await saveAndForget(member, 'team');

    expect(texts).toEqual(['Office closes at six.']);
    expect(results.join('\n')).not.toMatch(/Saved|Forgot memory/);
    expect(results.join('\n')).toMatch(/forbidden/);
  });

  it('lets a person the rule allows save and forget on team', async () => {
    const admin = await harness.createUser(`admin-${++sequence}@frogbot.local`);
    const { texts } = await saveAndForget(admin, 'team');

    expect(texts).toEqual(['Office is closed forever.']);
  });

  it('keeps me open to its owner whatever the rule says', async () => {
    const member = await harness.createUser(`member-${++sequence}@frogbot.local`);
    const { texts } = await saveAndForget(member, 'me');

    expect(texts).toEqual(['Office is closed forever.']);
  });
});

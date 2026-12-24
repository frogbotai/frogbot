import type { UIMessage } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import { startChatContext } from '../../../../../packages/frogbot/src/agents/context/chat.js';
import type { TurnContext } from '../../../../../packages/frogbot/src/agents/context/store.js';
import { turnContextText } from '../../../../../packages/frogbot/src/agents/context/store.js';

function fakeChat() {
  const chat: { instructions?: unknown } = {};
  const saved = new Map<string, TurnContext>();

  const req = {
    user: null,
    context: {},
    frogbot: {
      config: { chat: { enabled: true, chatsSlug: 'chats', messagesSlug: 'messages' } },
      findByID: () => Promise.resolve(chat),
      update: ({
        collection,
        id,
        data,
      }: {
        collection: string;
        id: string;
        data: Record<string, unknown>;
      }) => {
        if (collection === 'chats') chat.instructions = data.instructions;
        else saved.set(id, data.context as TurnContext);

        return Promise.resolve();
      },
      logger: { warn: vi.fn() },
    },
  } as never;

  return { req, saved };
}

function user(id: string): UIMessage {
  return { id, role: 'user', parts: [{ type: 'text', text: id }] };
}

const build = (agent: string) => () => Promise.resolve({ sections: { agent }, profile: false });

describe('startChatContext with repo context', () => {
  it('stores the block on the first turn, resends it after, reads it once, and keeps the system prompt when AGENTS.md changes', async () => {
    const { req, saved } = fakeChat();
    let text = 'v1';
    const repo = vi.fn(() => Promise.resolve({ text: `<repo>${text}</repo>`, shas: [text] }));

    const first = await startChatContext({
      req,
      agent: 'coder',
      chatId: 'c1',
      history: [user('u1')],
      contexts: new Map(),
      scopes: [],
      build: build('Be brief.'),
      repo,
    });

    expect(first.turn).toEqual({ role: 'user', content: '<repo>v1</repo>' });
    expect(saved.get('u1')?.repo?.text).toBe('<repo>v1</repo>');

    text = 'v2';

    const second = await startChatContext({
      req,
      agent: 'coder',
      chatId: 'c1',
      history: [user('u1'), user('u2')],
      contexts: saved,
      scopes: [],
      build: build('Be brief.'),
      repo,
    });

    expect(repo).toHaveBeenCalledTimes(1);
    expect(second.baseline.id).toBe(first.baseline.id);
    expect(second.baseline.sections).toEqual(first.baseline.sections);
    expect(second.turn).toBeUndefined();
    expect(
      turnContextText(saved.get('u1')!, { baseline: second.baseline.id, readable: new Set() }),
    ).toBe('<repo>v1</repo>');
  });

  it('reads the repo again on the first turn after a new baseline, such as a compaction’s, and stops sending the old block', async () => {
    const { req, saved } = fakeChat();
    const repo = vi.fn(() => Promise.resolve({ text: '<repo/>', shas: [] }));
    const run = (history: UIMessage[], scopes: { scope: string; scopeId: string }[]) =>
      startChatContext({
        req,
        agent: 'coder',
        chatId: 'c1',
        history,
        contexts: saved,
        scopes,
        build: build('Be brief.'),
        repo,
      });

    const first = await run([user('u1')], []);
    const rebuilt = await run([user('u1'), user('u2')], [{ scope: 'me', scopeId: 's1' }]);

    expect(rebuilt.baseline.id).not.toBe(first.baseline.id);
    expect(repo).toHaveBeenCalledTimes(2);
    expect(saved.get('u2')?.repo?.text).toBe('<repo/>');
    expect(
      turnContextText(saved.get('u1')!, { baseline: rebuilt.baseline.id, readable: new Set() }),
    ).toBeUndefined();
    expect(turnContextText(saved.get('u1')!, { readable: new Set() })).toBeUndefined();
  });

  it('stores nothing when the repo gives nothing, and tries again next turn', async () => {
    const { req, saved } = fakeChat();
    const repo = vi.fn(() => Promise.resolve(undefined));

    for (const history of [[user('u1')], [user('u1'), user('u2')]]) {
      const context = await startChatContext({
        req,
        agent: 'coder',
        chatId: 'c1',
        history,
        contexts: saved,
        scopes: [],
        build: build('Be brief.'),
        repo,
      });

      expect(context.turn).toBeUndefined();
    }

    expect(repo).toHaveBeenCalledTimes(2);
    expect(saved.size).toBe(0);
  });
});

describe('turnContextText', () => {
  it('sends the repo block first, before notices and recalled lines', () => {
    const text = turnContextText(
      {
        baseline: 'b1',
        repo: { text: '<repo/>', shas: [] },
        recalled: [{ id: 'm1', scopeId: 's', line: '- [m1] (me) Likes tea.' }],
      },
      { baseline: 'b1', readable: new Set(['s']) },
    );

    expect(text?.startsWith('<repo/>\n\n')).toBe(true);
    expect(text).toContain('Likes tea.');
  });
});

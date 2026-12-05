import { describe, expect, it } from 'vitest';

import { withChatSearchTools } from '../../../../packages/frogbot/src/chat/search/agent.js';
import { withChatSearchIndexes } from '../../../../packages/frogbot/src/chat/search/indexes.js';
import { ownChats } from '../../../../packages/frogbot/src/chat/search/shared.js';
import type { CollectionConfig } from '../../../../packages/frogbot/src/collections/config/types.js';
import type { AnyTool, ToolCtx } from '../../../../packages/frogbot/src/tools/types.js';

const tool = (slug: string) => ({ slug }) as AnyTool;

describe('chat search config', () => {
  it('adds both tools only when chatSearch is on, and rejects other values', () => {
    expect(withChatSearchTools({ chatSearch: undefined, slug: 'a', tools: undefined })).toBe(
      undefined,
    );
    expect(
      withChatSearchTools({ chatSearch: true, slug: 'a', tools: [tool('x')] })?.map(
        ({ slug }) => slug,
      ),
    ).toEqual(['x', 'chat_search', 'chat_read']);
    expect(
      withChatSearchTools({ chatSearch: { chats: 'agent' }, slug: 'a', tools: [] })?.map(
        ({ slug }) => slug,
      ),
    ).toEqual(['chat_search', 'chat_read']);

    for (const chatSearch of ['yes', { chats: 'mine' }, { chats: 'all', extra: 1 }]) {
      expect(() => withChatSearchTools({ chatSearch, slug: 'a', tools: [] })).toThrow(
        "Agent 'a' chatSearch must be true, false, or { chats: 'all' | 'agent' }.",
      );
    }

    expect(() =>
      withChatSearchTools({ chatSearch: true, slug: 'a', tools: [tool('chat_read')] }),
    ).toThrow("Tool slug 'chat_read' is reserved for agent chat search.");
  });

  it('indexes message text and chat titles, and reserves the index name', () => {
    const chats: CollectionConfig = { slug: 'chats', fields: [] };
    const messages: CollectionConfig = { slug: 'messages', fields: [] };
    const [indexedChats, indexedMessages] = withChatSearchIndexes({
      chatsSlug: 'chats',
      messagesSlug: 'messages',
      collections: [chats, messages],
    });

    expect(indexedChats.search).toEqual({
      chat: { lexical: { fields: ['title'] }, filters: { fields: ['createdAt'] } },
    });
    expect(indexedMessages.search).toEqual({
      chat: { lexical: { fields: ['text'] }, filters: { fields: ['chat', 'createdAt', 'status'] } },
    });
    expect(() =>
      withChatSearchIndexes({
        chatsSlug: 'chats',
        messagesSlug: 'messages',
        collections: [{ ...chats, search: { chat: { lexical: { fields: ['title'] } } } }],
      }),
    ).toThrow("Search index 'chat' on collection 'chats' is reserved for agent chat search.");
  });
});

describe('ownChats', () => {
  function ctxWith(fields: string[]): ToolCtx {
    return {
      agent: { slug: 'a' },
      req: {
        frogbot: {
          config: { chat: { enabled: true, chatsSlug: 'chats', messagesSlug: 'messages' } },
          db: {
            payload: {
              collections: {
                chats: { config: { flattenedFields: fields.map((name) => ({ name })) } },
              },
            },
          },
        },
      },
    } as unknown as ToolCtx;
  }

  it('leaves out consult chats once the chats collection has a kind field', async () => {
    expect(await ownChats(ctxWith(['user', 'agent', 'kind']), 1, 'agent')).toEqual([
      { user: { equals: 1 } },
      { agent: { equals: 'a' } },
      { kind: { not_equals: 'consult' } },
    ]);
  });

  it('adds no kind filter to a chats collection without the field', async () => {
    expect(await ownChats(ctxWith(['user', 'agent']), 1, 'agent')).toEqual([
      { user: { equals: 1 } },
      { agent: { equals: 'a' } },
    ]);
  });
});

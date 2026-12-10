import { describe, expect, it, vi } from 'vitest';

import { defaultChatsCollection } from '../../../../../packages/frogbot/src/chat/collections/chats.js';
import { defaultMessagesCollection } from '../../../../../packages/frogbot/src/chat/collections/messages.js';
import type { FieldAccess } from '../../../../../packages/frogbot/src/collections/config/types.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

const collection = defaultMessagesCollection({ slug: 'messages', chatsSlug: 'chats' });

function reqWithUser(id?: string, context: FrogBotRequest['context'] = {}) {
  return { context, ...(id ? { user: { id } } : {}) } as FrogBotRequest;
}

function reqWithChat(
  chat: Record<string, unknown> | null,
  context: FrogBotRequest['context'] = {},
) {
  return {
    ...reqWithUser('u1', context),
    frogbot: { findByID: () => Promise.resolve(chat), config: { pieces: { instances: [] } } },
  } as unknown as FrogBotRequest;
}

const channelChat = {
  id: 'chat-1',
  user: 'u1',
  channel: 'slack',
  channelKey: 'channel-key',
  channelThread: { account: 'slack-support', thread: { id: 'thread-1' } },
};

const channelContext = {
  channel: { piece: 'slack', threadId: 'thread-1', author: { id: 'U1' } },
};

function field(name: string) {
  return collection.fields.find((f) => 'name' in f && f.name === name);
}

describe('defaultMessagesCollection', () => {
  it('produces the base config shape', () => {
    expect(collection).toMatchSnapshot();
  });

  it('binds the provided slug and chat relation', () => {
    const renamed = defaultMessagesCollection({ slug: 'turns', chatsSlug: 'conversations' });

    expect(renamed.slug).toBe('turns');

    const chat = renamed.fields.find((f) => 'name' in f && f.name === 'chat');

    expect(chat).toMatchObject({
      type: 'relationship',
      relationTo: 'conversations',
      required: true,
      index: true,
    });
  });

  it('defines message, turn coordination, and usage fields', () => {
    const names = collection.fields.map((f) => ('name' in f ? f.name : undefined));

    expect(names).toEqual([
      'id',
      'chat',
      'role',
      'parts',
      'metadata',
      'text',
      'summaries',
      'status',
      'delivery',
      'model',
      'reasoning',
      'mode',
      'author',
      'settlements',
      'context',
      'version',
      'usage',
    ]);
  });

  it('works out run summaries on read in the reader’s language, never stored', async () => {
    const summaries = field('summaries') as {
      virtual: boolean;
      hooks: { afterRead: ((args: unknown) => unknown)[] };
    };

    const readPage = {
      slug: 'read_page',
      summary: { en: 'read pages', de: 'Seiten gelesen' },
      description: 'Read',
      execute: () => '',
    };

    const req = {
      i18n: { language: 'de', fallbackLanguage: 'en', t: (key: string) => key },
      frogbot: { agents: { a: { config: { tools: [readPage] } } }, logger: { error: () => {} } },
    };

    const parts = [
      { type: 'tool-read_page', toolCallId: 'c1', state: 'output-available', input: {} },
      { type: 'tool-read_page', toolCallId: 'c2', state: 'output-available', input: {} },
      { type: 'text', text: 'Done' },
    ];

    expect(summaries.virtual).toBe(true);
    expect(await summaries.hooks.afterRead[0]({ req, siblingData: { parts } })).toEqual({
      'c1+2': 'Seiten gelesen',
    });
    expect(await summaries.hooks.afterRead[0]({ req, siblingData: {} })).toBeUndefined();
  });

  it('words a stored run with the tools of the chat’s agent, looking the chat up once', async () => {
    const summaries = field('summaries') as {
      hooks: { afterRead: ((args: unknown) => Promise<unknown>)[] };
    };

    const readPage = (summary: string) => ({
      slug: 'read_page',
      summary,
      description: 'Read',
      execute: () => '',
    });

    const findByID = vi.fn(() => Promise.resolve({ id: 'chat-1', agent: 'sales' }));

    const req = {
      i18n: { language: 'en', fallbackLanguage: 'en', t: (key: string) => key },
      frogbot: {
        agents: {
          support: { config: { tools: [readPage('read for support')] } },
          sales: { config: { tools: [readPage('read for sales')] } },
        },
        findByID,
        logger: { warn: () => {} },
      },
    };

    const parts = [{ type: 'tool-read_page', toolCallId: 'c1', state: 'output-available' }];
    const read = () =>
      summaries.hooks.afterRead[0]({ req, siblingData: { chat: 'chat-1', parts } });

    expect(await read()).toEqual({ 'c1+1': 'Read for sales' });
    expect(await read()).toEqual({ 'c1+1': 'Read for sales' });
    expect(findByID).toHaveBeenCalledOnce();
  });

  it('defaults messages to an indexed active status and a zero version', () => {
    expect(field('status')).toMatchObject({
      type: 'select',
      options: ['active', 'queued'],
      defaultValue: 'active',
      index: true,
    });
    expect(field('delivery')).toMatchObject({ type: 'select', options: ['queue', 'steer'] });
    expect(field('version')).toMatchObject({
      type: 'number',
      defaultValue: 0,
      admin: { hidden: true },
    });
  });

  it('types author and settlements as turn coordinator shapes', () => {
    const schema = (name: string) =>
      (
        field(name) as { jsonSchema?: Array<(args: { jsonSchema: object }) => object> }
      ).jsonSchema?.[0]({ jsonSchema: {} });

    expect(schema('author')).toEqual({ tsType: "import('frogbot').TurnActor" });
    expect(schema('settlements')).toEqual({
      tsType: "Record<string, import('frogbot').ClientToolSettlement>",
    });
    expect(field('settlements')).toMatchObject({ type: 'json', admin: { hidden: true } });
  });

  it.each(['status', 'delivery', 'model', 'reasoning', 'mode', 'author', 'settlements', 'version'])(
    'blocks direct writes to the %s field',
    async (name) => {
      const access = (field(name) as { access?: { create?: FieldAccess; update?: FieldAccess } })
        .access;

      expect(await access?.create?.({ req: reqWithUser('u1') } as never)).toBe(false);
      expect(await access?.update?.({ req: reqWithUser('u1') } as never)).toBe(false);
    },
  );

  it('hides stored turn context from clients: no read, create or update', async () => {
    const access = (
      field('context') as {
        access?: { read?: FieldAccess; create?: FieldAccess; update?: FieldAccess };
      }
    ).access;

    for (const kind of ['read', 'create', 'update'] as const) {
      expect(await access?.[kind]?.({ req: reqWithUser('u1') } as never)).toBe(false);
    }

    expect(field('context')).toMatchObject({ type: 'json', admin: { hidden: true } });
  });

  it('types parts as UIMessage parts via jsonSchema', () => {
    const parts = collection.fields.find((f) => 'name' in f && f.name === 'parts') as {
      jsonSchema?: Array<(args: { jsonSchema: object }) => object>;
    };

    expect(parts.jsonSchema?.[0]({ jsonSchema: {} })).toEqual({
      tsType: "import('frogbot').UIMessage['parts']",
    });
  });

  it('enables soft delete and lists messages ungrouped in the admin', () => {
    expect(collection.trash).toBe(true);
    expect(collection.admin).not.toHaveProperty('group');
  });

  it('hides the collection from the admin by default', () => {
    expect(collection.admin).toMatchObject({ hidden: true });
  });

  it('uses a message icon that differs from the Chats icon', () => {
    const chats = defaultChatsCollection({ slug: 'chats', userSlug: 'users' });

    expect(collection.admin?.icon).toBe('message-square-text');
    expect(collection.admin?.icon).not.toBe(chats.admin?.icon);
  });

  it('blocks direct writes to the usage group', async () => {
    const usage = collection.fields.find((f) => 'name' in f && f.name === 'usage') as {
      access?: { create?: FieldAccess; update?: FieldAccess };
    };

    expect(await usage.access?.create?.({ req: reqWithUser('u1') } as never)).toBe(false);
    expect(await usage.access?.update?.({ req: reqWithUser('u1') } as never)).toBe(false);
  });

  it('writes framework usage from hook context', async () => {
    const hook = collection.hooks?.beforeChange?.[0];
    const usage = { totalTokens: 3 };
    const data = await hook?.({
      data: { role: 'assistant' },
      context: { frogbotMessageUsage: usage },
      originalDoc: { usage: { totalTokens: 2 } },
    } as never);

    expect(data).toMatchObject({ usage: { totalTokens: 5 } });
  });

  it('keeps a hidden, read-only text copy of the parts in step with each write', async () => {
    const hook = collection.hooks?.beforeChange?.[0];
    const text = field('text') as {
      admin?: { hidden?: boolean };
      access?: { create?: FieldAccess; update?: FieldAccess };
    };

    expect(text.admin?.hidden).toBe(true);
    expect(await text.access?.update?.({ req: reqWithUser('u1') } as never)).toBe(false);

    const updated = await hook?.({
      data: { parts: [{ type: 'text', text: 'Acme pays net 30.' }] },
      context: {},
      originalDoc: { role: 'assistant', text: '' },
    } as never);

    const untouched = await hook?.({
      data: { status: 'active' },
      context: {},
      originalDoc: { role: 'assistant', text: 'Kept.' },
    } as never);

    expect(updated).toMatchObject({ text: 'Acme pays net 30.' });
    expect(untouched).not.toHaveProperty('text');
  });

  describe('access', () => {
    it('create requires an authenticated user', async () => {
      expect(await collection.access?.create?.({ slug: 'test', req: reqWithUser('u1') })).toBe(
        true,
      );
      expect(await collection.access?.create?.({ slug: 'test', req: reqWithUser() })).toBe(false);
    });

    it.each([
      ['allows', 'the caller’s own web chat', { id: 'chat-1', user: 'u1' }, {}],
      ['refuses', 'another user’s web chat', { id: 'chat-1', user: 'u2' }, {}],
      ['refuses', 'a channel chat from outside its channel', channelChat, {}],
      ['allows', 'a channel chat from its own channel thread', channelChat, channelContext],
      ['refuses', 'a missing chat', null, {}],
    ])('create %s a message into %s', async (verdict, _, chat, context) => {
      const req = reqWithChat(chat, context);

      expect(
        await collection.access?.create?.({ slug: 'test', req, data: { chat: 'chat-1' } }),
      ).toBe(verdict === 'allows');
    });

    it('read resolves ownership through the chat relation', async () => {
      expect(await collection.access?.read?.({ slug: 'test', req: reqWithUser('u1') })).toEqual({
        'chat.user': { equals: 'u1' },
      });
      expect(await collection.access?.read?.({ slug: 'test', req: reqWithUser() })).toBe(false);
    });

    it('update/delete are limited to the caller’s web chats', async () => {
      for (const op of ['update', 'delete'] as const) {
        expect(await collection.access?.[op]?.({ slug: 'test', req: reqWithUser('u1') })).toEqual({
          'chat.user': { equals: 'u1' },
          'chat.channelKey': { exists: false },
        });
        expect(await collection.access?.[op]?.({ slug: 'test', req: reqWithUser() })).toBe(false);
        expect(
          await collection.access?.[op]?.({ slug: 'test', req: reqWithUser('u1', channelContext) }),
        ).toBe(false);
      }
    });

    it('blocks moving a message to another chat', async () => {
      const access = (field('chat') as { access?: { update?: FieldAccess } }).access;

      expect(await access?.update?.({ req: reqWithUser('u1') } as never)).toBe(false);
    });

    it('permits per-operation access overrides', async () => {
      const read = () => true as const;
      const configured = defaultMessagesCollection({
        slug: 'messages',
        chatsSlug: 'chats',
        access: { read },
      });

      expect(configured.access?.read).toBe(read);
      expect(await configured.access?.update?.({ slug: 'test', req: reqWithUser('u1') })).toEqual({
        'chat.user': { equals: 'u1' },
        'chat.channelKey': { exists: false },
      });
    });
  });
});

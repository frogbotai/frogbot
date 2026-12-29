import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  CHAT_ARTIFACTS_SLUG,
  type ChatArtifactsExtension,
  extendChatArtifacts,
} from '../../../../packages/frogbot/src/artifacts/collection.js';
import { CHAT_ASSETS_SLUG } from '../../../../packages/frogbot/src/chat/collections/assets.js';
import { PERSON_CHATS } from '../../../../packages/frogbot/src/chat/collections/chats.js';
import { CHAT_TURN_EVENTS_SLUG } from '../../../../packages/frogbot/src/chat/collections/turnEvents.js';
import { CHAT_TURNS_SLUG } from '../../../../packages/frogbot/src/chat/collections/turns.js';
import { resolveChatCollections } from '../../../../packages/frogbot/src/chat/resolveChatCollections.js';
import type { CollectionConfig } from '../../../../packages/frogbot/src/collections/config/types.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';

const agents: FrogBotConfig['agents'] = [
  { slug: 'assistant', model: 'openai/gpt-5.6-luna', instructions: 'Assist.' },
];

function make(collections: CollectionConfig[], overrides?: Partial<FrogBotConfig>): FrogBotConfig {
  return {
    secret: 'test-secret',
    db: {} as FrogBotConfig['db'],
    collections,
    agents,
    ...overrides,
  };
}

function slugs(collections: CollectionConfig[]): string[] {
  return collections.map((c) => c.slug);
}

describe('resolveChatCollections', () => {
  it('is disabled when neither agents nor markers are present', () => {
    const collections = [{ slug: 'posts', fields: [] }];
    const result = resolveChatCollections(make(collections, { agents: undefined }));

    expect(result.chat).toEqual({ enabled: false });
    expect(result.collections).toBe(collections);
  });

  it('injects default chat, message, asset, and turn collections when agents are configured', () => {
    const result = resolveChatCollections(make([]));

    expect(slugs(result.collections)).toEqual([
      'chats',
      'messages',
      CHAT_ASSETS_SLUG,
      CHAT_TURNS_SLUG,
      CHAT_TURN_EVENTS_SLUG,
    ]);
    expect(result.chat).toEqual({
      enabled: true,
      chatsSlug: 'chats',
      messagesSlug: 'messages',
      assetsSlug: CHAT_ASSETS_SLUG,
    });
  });

  it('keeps user collections and appends the injected chat collections', () => {
    const result = resolveChatCollections(make([{ slug: 'posts', fields: [] }]));

    expect(slugs(result.collections)).toEqual([
      'posts',
      'chats',
      'messages',
      CHAT_ASSETS_SLUG,
      CHAT_TURNS_SLUG,
      CHAT_TURN_EVENTS_SLUG,
    ]);
  });

  it('enables persistence when a marker is present without agents', () => {
    const result = resolveChatCollections(
      make([{ slug: 'convos', chat: true, fields: [] }], { agents: undefined }),
    );

    expect(result.chat).toEqual({
      enabled: true,
      chatsSlug: 'convos',
      messagesSlug: 'messages',
      assetsSlug: CHAT_ASSETS_SLUG,
    });
    expect(slugs(result.collections)).toEqual([
      'convos',
      'messages',
      CHAT_ASSETS_SLUG,
      CHAT_TURNS_SLUG,
      CHAT_TURN_EVENTS_SLUG,
    ]);
  });

  it('adopts a `chat: true` collection under its own slug and merges base fields', () => {
    const result = resolveChatCollections(
      make([{ slug: 'conversations', chat: true, fields: [{ name: 'department', type: 'text' }] }]),
    );

    expect(result.chat).toEqual({
      enabled: true,
      chatsSlug: 'conversations',
      messagesSlug: 'messages',
      assetsSlug: CHAT_ASSETS_SLUG,
    });

    const chats = result.collections.find((c) => c.slug === 'conversations');

    expect(chats?.fields.map((f) => ('name' in f ? f.name : undefined))).toEqual([
      'department',
      'title',
      'user',
      'agent',
      'parentChat',
      'kind',
      'status',
      'lastOutcome',
      'channel',
      'externalId',
      'channelKey',
      'channelThread',
      'channelLabel',
      'lastMessageAt',
      'autoApprove',
      'instructions',
      'todos',
    ]);
  });

  it('adopts a `message: true` collection and wires its chat relation to the resolved chat slug', () => {
    const result = resolveChatCollections(
      make([
        { slug: 'conversations', chat: true, fields: [] },
        { slug: 'turns', message: true, fields: [] },
      ]),
    );

    expect(result.chat).toEqual({
      enabled: true,
      chatsSlug: 'conversations',
      messagesSlug: 'turns',
      assetsSlug: CHAT_ASSETS_SLUG,
    });

    const turns = result.collections.find((c) => c.slug === 'turns');
    const chat = turns?.fields.find((f) => 'name' in f && f.name === 'chat');

    expect(chat).toMatchObject({ relationTo: 'conversations' });
  });

  it('an adopted message: true collection inherits the hidden admin default', () => {
    const result = resolveChatCollections(make([{ slug: 'turns', message: true, fields: [] }]));

    const turns = result.collections.find((c) => c.slug === 'turns');

    expect(turns?.admin?.hidden).toBe(true);
  });

  it('admin.hidden: false on the message collection unhides it and keeps the default icon and list columns', () => {
    const result = resolveChatCollections(
      make([{ slug: 'messages', message: true, admin: { hidden: false }, fields: [] }]),
    );

    const messages = result.collections.find((c) => c.slug === 'messages');

    expect(messages?.admin).toEqual({
      hidden: false,
      icon: 'message-square-text',
      views: [{ type: 'list', defaultFields: ['chat', 'role', 'createdAt'] }],
    });
  });

  it('admin.icon: send replaces the message icon while preserving the unhide override and list columns', () => {
    const config = make([
      { slug: 'messages', message: true, admin: { hidden: false, icon: 'send' }, fields: [] },
    ]);

    const result = resolveChatCollections(config);
    const messages = result.collections.find((collection) => collection.slug === 'messages');

    expect(messages?.admin).toEqual({
      hidden: false,
      icon: 'send',
      views: [{ type: 'list', defaultFields: ['chat', 'role', 'createdAt'] }],
    });
  });

  it("adds the person's-chats filter to every view of an adopted chat collection that sets its own views", () => {
    const result = resolveChatCollections(
      make([
        {
          slug: 'convos',
          chat: true,
          admin: {
            views: [
              { type: 'list', defaultFields: ['title'] },
              { type: 'board', groupBy: 'agent', filter: { title: { exists: true } } },
            ],
          },
          fields: [{ name: 'title', type: 'text' }],
        },
      ]),
    );

    const convos = result.collections.find((c) => c.slug === 'convos');

    expect(convos?.admin?.views).toEqual([
      { type: 'list', defaultFields: ['title'], filter: PERSON_CHATS },
      {
        type: 'board',
        groupBy: 'agent',
        filter: { and: [{ title: { exists: true } }, PERSON_CHATS] },
      },
    ]);
  });

  it("adds a list view with the person's-chats filter when an adopted chat collection has none", () => {
    const result = resolveChatCollections(
      make([
        {
          slug: 'convos',
          chat: true,
          admin: { views: [{ type: 'board', groupBy: 'agent' }] },
          fields: [],
        },
      ]),
    );

    const views = result.collections.find((c) => c.slug === 'convos')?.admin?.views;

    expect(views).toContainEqual({ type: 'list', filter: PERSON_CHATS });
  });

  it('trashes and restores only the consults and threads a chat started', async () => {
    const chats = resolveChatCollections(make([])).collections.find((c) => c.slug === 'chats');
    const update = vi.fn().mockResolvedValue({ docs: [], errors: [] });
    const req = { frogbot: { update } };
    const trashHook = chats?.hooks?.afterChange?.at(-2);

    await trashHook?.({
      collection: chats,
      context: {},
      data: {},
      doc: { id: 1, deletedAt: '2026-12-29T00:00:00.000Z' },
      previousDoc: { id: 1, deletedAt: null },
      operation: 'update',
      req,
    } as never);

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'chats',
        where: {
          and: [
            { parentChat: { equals: 1 } },
            { or: [{ kind: { equals: 'consult' } }, { kind: { equals: 'thread' } }] },
            { deletedAt: { exists: false } },
          ],
        },
      }),
    );
  });

  it('fails the trash when a consult or thread could not follow its chat', async () => {
    const chats = resolveChatCollections(make([])).collections.find((c) => c.slug === 'chats');
    const update = vi.fn().mockResolvedValue({
      docs: [],
      errors: [{ id: 2, message: 'The turn could not be stopped.' }],
    });

    const trashHook = chats?.hooks?.afterChange?.at(-2);

    await expect(
      trashHook?.({
        collection: chats,
        context: {},
        data: {},
        doc: { id: 1, deletedAt: '2026-12-29T00:00:00.000Z' },
        previousDoc: { id: 1, deletedAt: null },
        operation: 'update',
        req: { frogbot: { update } },
      } as never),
    ).rejects.toThrow('The turn could not be stopped.');
  });

  it("leaves a chat's Trash state alone on an update that doesn't change it", async () => {
    const chats = resolveChatCollections(make([])).collections.find((c) => c.slug === 'chats');
    const hooks = chats?.hooks?.beforeChange ?? [];
    const run = (data: Record<string, unknown>, deletedAt: string | null) =>
      hooks.at(-1)?.({
        collection: chats,
        context: {},
        data,
        operation: 'update',
        originalDoc: { id: 1, deletedAt },
        req: {},
      } as never);

    expect(await Promise.resolve(run({ title: 'New', deletedAt: null }, null))).toEqual({
      title: 'New',
    });
    expect(
      await Promise.resolve(run({ instructions: {}, deletedAt: null }, '2026-12-29T00:00:00.000Z')),
    ).toEqual({ instructions: {}, deletedAt: null });
    expect(await Promise.resolve(run({ deletedAt: '2026-12-29T00:00:00.000Z' }, null))).toEqual({
      deletedAt: '2026-12-29T00:00:00.000Z',
    });
  });

  it('wires the chats user relation to the derived user collection', () => {
    const result = resolveChatCollections(make([{ slug: 'members', auth: true, fields: [] }]));
    const chats = result.collections.find((c) => c.slug === 'chats');
    const user = chats?.fields.find((f) => 'name' in f && f.name === 'user');

    expect(user).toMatchObject({ relationTo: 'members' });
  });

  it('throws when two collections carry the same marker', () => {
    const collections: CollectionConfig[] = [
      { slug: 'a', chat: true, fields: [] },
      { slug: 'b', chat: true, fields: [] },
    ];

    expect(() => resolveChatCollections(make(collections))).toThrow(
      '[frogbot] Multiple collections marked `chat: true` (a, b). Mark exactly one.',
    );
  });

  it('throws when one collection is marked as both chat and message', () => {
    expect(() =>
      resolveChatCollections(make([{ slug: 'both', chat: true, message: true, fields: [] }])),
    ).toThrow("[frogbot] Collection 'both' is marked as both `chat` and `message`. Pick one.");
  });

  it('throws when an unmarked collection occupies a default chat slug', () => {
    expect(() => resolveChatCollections(make([{ slug: 'chats', fields: [] }]))).toThrow(
      "[frogbot] Collection slug 'chats' conflicts with the default chat collection. " +
        'Add `chat: true` to adopt it, or rename it.',
    );
    expect(() => resolveChatCollections(make([{ slug: 'messages', fields: [] }]))).toThrow(
      "[frogbot] Collection slug 'messages' conflicts with the default chat message collection. " +
        'Add `message: true` to adopt it, or rename it.',
    );
  });

  it.each([
    'user',
    'parentChat',
    'kind',
    'status',
    'lastOutcome',
    'channel',
    'externalId',
    'channelKey',
    'channelThread',
    'channelLabel',
    'instructions',
  ])('throws when a marked chat collection redefines `%s`', (name) => {
    expect(() =>
      resolveChatCollections(
        make([{ slug: 'convos', chat: true, fields: [{ name, type: 'text' }] }]),
      ),
    ).toThrow(`[frogbot] Field '${name}' on collection 'convos' is reserved by chat persistence.`);
  });

  it.each([
    'id',
    'parts',
    'chat',
    'status',
    'delivery',
    'model',
    'reasoning',
    'author',
    'settlements',
    'context',
    'version',
  ])('throws when a marked message collection redefines `%s`', (name) => {
    expect(() =>
      resolveChatCollections(
        make([{ slug: 'turns', message: true, fields: [{ name, type: 'json' }] }]),
      ),
    ).toThrow(`[frogbot] Field '${name}' on collection 'turns' is reserved by chat persistence.`);
  });

  describe('with an extension from a plugin', () => {
    const extension: ChatArtifactsExtension = {
      collection: (collection, { chatsSlug }) => ({
        ...collection,
        fields: [...collection.fields, { name: 'folder', type: 'text', label: chatsSlug }],
      }),
      beforeChatDelete: vi.fn(),
    };

    it('applies it, and runs its hook before the chat’s files and rows are deleted', () => {
      const own = vi.fn();
      const report = {
        slug: 'report',
        label: 'Report',
        component: '/Report',
        instructions: 'Write a report.',
        content: z.object({}),
      };

      const { collections } = resolveChatCollections(
        extendChatArtifacts(
          make([{ slug: 'chats', chat: true, fields: [], hooks: { beforeDelete: [own] } }], {
            agents: [{ ...agents[0], artifacts: [report] }],
          }),
          extension,
        ),
      );

      const artifacts = collections.find(({ slug }) => slug === CHAT_ARTIFACTS_SLUG);
      const beforeDelete = collections.find(({ slug }) => slug === 'chats')?.hooks?.beforeDelete;

      expect(artifacts?.fields.at(-1)).toMatchObject({ name: 'folder', label: 'chats' });
      expect(beforeDelete?.[0]).toBe(extension.beforeChatDelete);
      expect(beforeDelete?.[2]).toBe(own);
      expect(beforeDelete).toHaveLength(7);
    });

    it('ignores it when no agent has artifacts', () => {
      const { collections } = resolveChatCollections(extendChatArtifacts(make([]), extension));

      expect(slugs(collections)).not.toContain(CHAT_ARTIFACTS_SLUG);
      expect(collections.find(({ slug }) => slug === 'chats')?.hooks?.beforeDelete).not.toContain(
        extension.beforeChatDelete,
      );
    });
  });
});

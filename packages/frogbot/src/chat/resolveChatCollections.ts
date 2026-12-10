import type { CollectionView } from '../admin/views/types.js';
import { CHAT_ARTIFACTS_SLUG, defaultChatArtifactsCollection } from '../artifacts/collection.js';
import { collectArtifactKinds } from '../artifacts/sanitize.js';
import { cascadeDelete } from '../collections/config/cascadeDelete.js';
import { resolveMarkedCollection } from '../collections/config/resolveMarkedCollection.js';
import type { CollectionConfig } from '../collections/config/types.js';
import type { FrogBotConfig } from '../config/types.js';
import { cascadeTrash } from './cascadeTrash.js';
import { CHAT_ASSETS_SLUG, defaultChatAssetsCollection } from './collections/assets.js';
import { defaultChatsCollection, PERSON_CHATS } from './collections/chats.js';
import { defaultMessagesCollection } from './collections/messages.js';
import {
  CHAT_TURN_EVENTS_SLUG,
  defaultChatTurnEventsCollection,
} from './collections/turnEvents.js';
import { defaultChatTurnsCollection } from './collections/turns.js';
import { deleteChatAssets } from './deleteChatAssets.js';
import { resolveUserSlug } from './resolveUserSlug.js';
import { usesChatSearch, withChatSearchIndexes } from './search/indexes.js';
import type { SanitizedChatConfig } from './types.js';

export const DEFAULT_CHATS_SLUG = 'chats';
export const DEFAULT_MESSAGES_SLUG = 'messages';

type ResolvedChat = {
  collections: CollectionConfig[];
  chat: SanitizedChatConfig;
};

function findChatCollection(
  collections: CollectionConfig[],
  marker: 'chat' | 'message',
): CollectionConfig | undefined {
  const marked = collections.filter((c) => c[marker] === true);
  if (marked.length > 1) {
    throw new Error(
      `[frogbot] Multiple collections marked \`${marker}: true\` (${marked.map((c) => c.slug).join(', ')}). ` +
        'Mark exactly one.',
    );
  }

  return marked[0];
}

function withAssetCleanup(
  collection: CollectionConfig,
  slugs: Parameters<typeof deleteChatAssets>[0],
): CollectionConfig {
  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      beforeDelete: [deleteChatAssets(slugs), ...(collection.hooks?.beforeDelete ?? [])],
    },
  };
}

function chatLifecycle({
  collection,
  chatsSlug,
  messagesSlug,
}: {
  collection: CollectionConfig;
  chatsSlug: string;
  messagesSlug: string;
}): CollectionConfig {
  const withMessages = cascadeDelete(collection, { collection: messagesSlug, field: 'chat' });
  const withReplyLogs = cascadeDelete(withMessages, {
    collection: CHAT_TURN_EVENTS_SLUG,
    field: 'chat',
  });

  const withConsults = cascadeDelete(withReplyLogs, { collection: chatsSlug, field: 'parentChat' });

  return withoutConsults(cascadeTrash(withConsults, { field: 'parentChat' }));
}

function withoutConsults(collection: CollectionConfig): CollectionConfig {
  const views: CollectionView[] = (collection.admin?.views ?? []).map((view) => ({
    ...view,
    filter: view.filter ? { and: [view.filter, PERSON_CHATS] } : PERSON_CHATS,
  }));

  return {
    ...collection,
    admin: {
      ...collection.admin,
      views: views.some(
        (view) => view.type === 'list' || (view.type === 'custom' && view.shell === false),
      )
        ? views
        : [...views, { type: 'list', filter: PERSON_CHATS }],
    },
  };
}

export function resolveChatCollections(config: FrogBotConfig): ResolvedChat {
  const chatCollection = findChatCollection(config.collections, 'chat');
  const messageCollection = findChatCollection(config.collections, 'message');
  if (chatCollection && chatCollection === messageCollection) {
    throw new Error(
      `[frogbot] Collection '${chatCollection.slug}' is marked as both \`chat\` and \`message\`. Pick one.`,
    );
  }

  const enabled =
    config.agents !== undefined || chatCollection !== undefined || messageCollection !== undefined;

  if (!enabled) {
    return { collections: config.collections, chat: { enabled: false } };
  }

  const chatsSlug = chatCollection?.slug ?? DEFAULT_CHATS_SLUG;
  const messagesSlug = messageCollection?.slug ?? DEFAULT_MESSAGES_SLUG;
  if (chatsSlug === messagesSlug) {
    throw new Error(`[frogbot] Chat and message collections must differ (both '${chatsSlug}').`);
  }

  const userSlug = resolveUserSlug(config);
  const kinds = collectArtifactKinds(config.agents);
  const withChats = resolveMarkedCollection({
    collectionLabel: 'chat',
    collections: config.collections,
    existing: chatCollection,
    marker: 'chat',
    feature: 'chat persistence',
    defaultCollection: defaultChatsCollection({ slug: chatsSlug, userSlug }),
    reservedFields: [
      'user',
      'parentChat',
      'kind',
      'channel',
      'externalId',
      'channelKey',
      'channelThread',
      'channelLabel',
      'instructions',
    ],
  });

  const withMessages = resolveMarkedCollection({
    collectionLabel: 'chat message',
    collections: withChats.map((collection) =>
      collection.slug === chatsSlug
        ? withAssetCleanup(chatLifecycle({ collection, chatsSlug, messagesSlug }), {
            chatsSlug,
            messagesSlug,
            assetsSlug: CHAT_ASSETS_SLUG,
            sources:
              kinds.length > 0
                ? [
                    {
                      collection: CHAT_ARTIFACTS_SLUG,
                      relationships: ['assets'],
                      fields: ['content'],
                    },
                  ]
                : [],
          })
        : collection,
    ),
    existing: messageCollection,
    marker: 'message',
    feature: 'chat persistence',
    defaultCollection: defaultMessagesCollection({ slug: messagesSlug, chatsSlug }),
    reservedFields: [
      'id',
      'parts',
      'text',
      'chat',
      'status',
      'delivery',
      'model',
      'reasoning',
      'author',
      'settlements',
      'context',
      'version',
      'clientNonce',
    ],
  });

  const searched = usesChatSearch(config.agents)
    ? withChatSearchIndexes({ chatsSlug, collections: withMessages, messagesSlug })
    : withMessages;

  const collections = [
    ...(kinds.length > 0
      ? searched.map((collection) =>
          collection.slug === chatsSlug
            ? cascadeDelete(collection, { collection: CHAT_ARTIFACTS_SLUG, field: 'chat' })
            : collection,
        )
      : searched),
    defaultChatAssetsCollection({ chatsSlug, userSlug }),
    defaultChatTurnsCollection(),
    defaultChatTurnEventsCollection(),
    ...(kinds.length > 0 ? [defaultChatArtifactsCollection({ chatsSlug, kinds })] : []),
  ];

  return {
    collections,
    chat: {
      enabled: true,
      chatsSlug,
      messagesSlug,
      assetsSlug: CHAT_ASSETS_SLUG,
      ...(kinds.length > 0 ? { artifactsSlug: CHAT_ARTIFACTS_SLUG } : {}),
    },
  };
}

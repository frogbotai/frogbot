import type { CollectionView } from '../admin/views/types.js';
import {
  CHAT_ARTIFACTS_SLUG,
  chatArtifactsExtensions,
  defaultChatArtifactsCollection,
} from '../artifacts/collection.js';
import { collectArtifactKinds } from '../artifacts/sanitize.js';
import { resolveUserSlug } from '../auth/resolveUserSlug.js';
import { cascadeDelete } from '../collections/config/cascadeDelete.js';
import { resolveMarkedCollection } from '../collections/config/resolveMarkedCollection.js';
import type {
  CollectionAfterChangeHook,
  CollectionBeforeChangeHook,
  CollectionBeforeDeleteHook,
  CollectionConfig,
} from '../collections/config/types.js';
import type { FrogBotConfig } from '../config/types.js';
import { transactionEnded } from '../jobs/transactions.js';
import type { Where } from '../types/payload.js';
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
import { withTurnRowDelete } from './deleteTurnRow.js';
import { usesChatSearch, withChatSearchIndexes } from './search/indexes.js';
import { findTurn, requestStop } from './turn/state.js';
import { usesThreads } from './turn/threadWakes.js';
import { usesJobTurns } from './turn/usesJobTurns.js';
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

function prependBeforeDelete(
  collection: CollectionConfig,
  hooks: CollectionBeforeDeleteHook[],
): CollectionConfig {
  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      beforeDelete: [...hooks, ...(collection.hooks?.beforeDelete ?? [])],
    },
  };
}

function chatLifecycle({
  beforeChatDelete,
  collection,
  chatsSlug,
  hasArtifacts,
  messagesSlug,
}: {
  beforeChatDelete: CollectionBeforeDeleteHook[];
  collection: CollectionConfig;
  chatsSlug: string;
  hasArtifacts: boolean;
  messagesSlug: string;
}): CollectionConfig {
  const withMessages = cascadeDelete(collection, { collection: messagesSlug, field: 'chat' });
  const withReplyLogs = cascadeDelete(withMessages, {
    collection: CHAT_TURN_EVENTS_SLUG,
    field: 'chat',
    text: true,
  });

  const withConsults = cascadeDelete(withReplyLogs, {
    collection: chatsSlug,
    field: 'parentChat',
    where: OWN_CHATS,
  });

  const withArtifacts = hasArtifacts
    ? cascadeDelete(withConsults, { collection: CHAT_ARTIFACTS_SLUG, field: 'chat' })
    : withConsults;

  const withCleanup = prependBeforeDelete(withArtifacts, [
    ...(hasArtifacts ? beforeChatDelete : []),
    deleteChatAssets({
      chatsSlug,
      messagesSlug,
      assetsSlug: CHAT_ASSETS_SLUG,
      sources: hasArtifacts
        ? [{ collection: CHAT_ARTIFACTS_SLUG, relationships: ['assets'], fields: ['content'] }]
        : [],
    }),
  ]);

  const withTrash = cascadeTrash(withCleanup, { field: 'parentChat', where: OWN_CHATS });

  return withTurnRowDelete(
    withoutServerChats({
      ...withTrash,
      hooks: {
        ...withTrash.hooks,
        beforeChange: [...(withTrash.hooks?.beforeChange ?? []), keepTrashState],
        afterChange: [...(withTrash.hooks?.afterChange ?? []), stopTrashedThread],
      },
    }),
  );
}

const OWN_CHATS: Where = { or: [{ kind: { equals: 'consult' } }, { kind: { equals: 'thread' } }] };

const keepTrashState: CollectionBeforeChangeHook = ({ data, operation, originalDoc }) => {
  if (operation !== 'update' || !originalDoc) return data;
  if ((data.deletedAt ?? null) !== (originalDoc.deletedAt ?? null)) return data;

  const { deletedAt: _unchanged, ...rest } = data;

  return rest;
};

const stopTrashedThread: CollectionAfterChangeHook = ({ doc, previousDoc, operation, req }) => {
  if (operation !== 'update' || doc.kind !== 'thread' || !doc.deletedAt || previousDoc?.deletedAt) {
    return doc;
  }

  const chatId = doc.id;

  void transactionEnded(req)
    .then(async (committed) => {
      if (!committed) return;

      const stopReq = await req.frogbot.createRequest({});
      const turn = await findTurn({ req: stopReq, chatId });

      if (turn?.state === 'running' && turn.attempt) {
        await requestStop({ req: stopReq, chatId, turnId: turn.attempt });
      }
    })
    .catch((error: unknown) => {
      req.frogbot.logger.error(
        { err: error, chatId },
        '[frogbot] Failed to stop a trashed thread.',
      );
    });

  return doc;
};

function withoutServerChats(collection: CollectionConfig): CollectionConfig {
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
  const hasArtifacts = kinds.length > 0;
  const extensions = chatArtifactsExtensions(config);
  const beforeChatDelete = extensions.flatMap((extension) => extension.beforeChatDelete ?? []);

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
      'status',
      'lastOutcome',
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
        ? chatLifecycle({ beforeChatDelete, collection, chatsSlug, hasArtifacts, messagesSlug })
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

  const artifacts = hasArtifacts
    ? [
        extensions.reduce(
          (current, extension) => extension.collection?.(current, { chatsSlug, kinds }) ?? current,
          defaultChatArtifactsCollection({ chatsSlug, kinds }),
        ),
      ]
    : [];

  const collections = [
    ...searched,
    defaultChatAssetsCollection({ chatsSlug, userSlug }),
    defaultChatTurnsCollection({ jobs: usesJobTurns(config), threads: usesThreads(config) }),
    defaultChatTurnEventsCollection(),
    ...artifacts,
  ];

  return {
    collections,
    chat: {
      enabled: true,
      chatsSlug,
      messagesSlug,
      assetsSlug: CHAT_ASSETS_SLUG,
      ...(hasArtifacts ? { artifactsSlug: CHAT_ARTIFACTS_SLUG } : {}),
    },
  };
}

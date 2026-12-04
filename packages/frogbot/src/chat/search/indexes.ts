import type { AgentConfig } from '../../agents/types.js';
import type { CollectionConfig } from '../../collections/config/types.js';

export const CHAT_SEARCH_INDEX = 'chat';

/** Whether any agent sets `chatSearch: true`, which turns on the chat search indexes. */
export function usesChatSearch(agents: readonly AgentConfig[] | undefined): boolean {
  return agents?.some((agent) => agent.chatSearch === true) ?? false;
}

function withIndex(
  collection: CollectionConfig,
  filters: string[],
  field: string,
): CollectionConfig {
  if (collection.search && Object.hasOwn(collection.search, CHAT_SEARCH_INDEX)) {
    throw new Error(
      `[frogbot] Search index '${CHAT_SEARCH_INDEX}' on collection '${collection.slug}' is reserved for agent chat search.`,
    );
  }

  return {
    ...collection,
    search: {
      ...collection.search,
      [CHAT_SEARCH_INDEX]: { lexical: { fields: [field] }, filters: { fields: filters } },
    },
  };
}

/** Adds the lexical indexes `chat_search` queries: message text, and chat titles. */
export function withChatSearchIndexes({
  chatsSlug,
  collections,
  messagesSlug,
}: {
  chatsSlug: string;
  collections: CollectionConfig[];
  messagesSlug: string;
}): CollectionConfig[] {
  return collections.map((collection) => {
    if (collection.slug === messagesSlug) {
      return withIndex(collection, ['chat', 'createdAt', 'status'], 'text');
    }

    if (collection.slug === chatsSlug) return withIndex(collection, ['createdAt'], 'title');

    return collection;
  });
}

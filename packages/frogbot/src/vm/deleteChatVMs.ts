import type { SanitizedChatConfig } from '../chat/types.js';
import type { CollectionAfterDeleteHook, CollectionConfig } from '../collections/config/types.js';
import type { VMAdapter } from './types.js';

const PAGE_SIZE = 100;

function withHook(collection: CollectionConfig): CollectionConfig {
  const deleteChatVMs: CollectionAfterDeleteHook = async ({ id, req }) => {
    const { vm } = req.frogbot;
    const contextRef = { collection: collection.slug, id };
    const ids: string[] = [];

    for (let page = 1; ; page += 1) {
      const found = await vm.find({ req, contextRef, limit: PAGE_SIZE, page });

      ids.push(
        ...found.docs.filter(({ contextRefs }) => contextRefs.length === 1).map((each) => each.id),
      );

      if (!found.hasNextPage) break;
    }

    for (const each of ids) {
      try {
        await vm.delete({ req, id: each });
      } catch (error) {
        req.frogbot.logger.error(
          { err: error, chatId: id, vmId: each },
          "[frogbot] Failed to delete a deleted chat's VM.",
        );
      }
    }
  };

  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      afterDelete: [...(collection.hooks?.afterDelete ?? []), deleteChatVMs],
    },
  };
}

/** Deletes a chat's VMs with the chat, unless a VM belongs to something else too. */
export function withChatVMs({
  chat,
  collections,
  vm,
}: {
  chat: SanitizedChatConfig;
  collections: CollectionConfig[];
  vm?: VMAdapter;
}): CollectionConfig[] {
  if (!vm || !chat.enabled) return collections;

  return collections.map((each) => (each.slug === chat.chatsSlug ? withHook(each) : each));
}

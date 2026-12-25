import type { SanitizedChatConfig } from '../chat/types.js';
import type { CollectionConfig, DocID } from '../collections/config/types.js';
import type { FrogBotRequest } from '../types/request.js';
import type { VM, VMAdapter } from './types.js';

const PAGE_SIZE = 100;

async function vmsOf(req: FrogBotRequest, collection: string, id: DocID): Promise<VM[]> {
  const vms: VM[] = [];

  for (let page = 1; ; page += 1) {
    const found = await req.frogbot.vm.find({
      req,
      contextRef: { collection, id },
      limit: PAGE_SIZE,
      page,
    });

    vms.push(...found.docs.filter(({ contextRefs }) => contextRefs.length === 1));

    if (!found.hasNextPage) return vms;
  }
}

function withHooks(collection: CollectionConfig): CollectionConfig {
  const { slug } = collection;

  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      afterChange: [
        ...(collection.hooks?.afterChange ?? []),
        async ({ doc, operation, previousDoc, req }) => {
          if (operation !== 'update' || !doc.deletedAt || previousDoc?.deletedAt) return doc;

          for (const { id } of await vmsOf(req, slug, doc.id)) {
            const { state } = await req.frogbot.vm.inspect({ req, id });

            if (state === 'running' || state === 'paused') await req.frogbot.vm.stop({ req, id });
          }

          return doc;
        },
      ],
      beforeDelete: [
        ...(collection.hooks?.beforeDelete ?? []),
        async ({ id, req }) => {
          for (const vm of await vmsOf(req, slug, id)) {
            await req.frogbot.vm.delete({ req, id: vm.id });
          }
        },
      ],
    },
  };
}

/**
 * Stops a chat's VMs when the chat is trashed, and deletes them before the chat is deleted, unless a VM belongs to
 * something else too. A VM that fails to stop or delete fails the chat's trash or delete, so it can be retried, as the
 * chat's assets do.
 */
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

  return collections.map((each) => (each.slug === chat.chatsSlug ? withHooks(each) : each));
}

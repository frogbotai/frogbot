import type { SanitizedChatConfig } from '../chat/types.js';
import type { CollectionConfig, DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import { isFrogBotError } from '../errors/isFrogBotError.js';
import type { FrogBotRequest } from '../types/request.js';
import { vmsOf, vmsUnder } from './chatVMs.js';
import type { VMAdapter } from './types.js';
import { stopKeepingWork } from './unsavedWork.js';

function withHooks(collection: CollectionConfig): CollectionConfig {
  const { slug } = collection;

  async function requireReachable(req: FrogBotRequest, id: DocID): Promise<void> {
    for (const { vm } of await vmsUnder(req, slug, [{ id, title: null }])) {
      try {
        await req.frogbot.vm.inspect({ req, id: vm.id });
      } catch (cause) {
        if (!isFrogBotError(cause, 'vm.unreachable')) throw cause;

        throw frogbotError('vm.unreachable', {
          detail:
            "The VM server can't be reached, so nothing changed. The chat and its VM's files are still here. Try again once the server is back.",
          cause,
        });
      }
    }
  }

  return {
    ...collection,
    admin: {
      ...collection.admin,
      custom: {
        ...collection.admin?.custom,
        frogbot: { ...collection.admin?.custom?.frogbot, vms: true },
      },
    },
    hooks: {
      ...collection.hooks,
      beforeChange: [
        async ({ data, operation, originalDoc, req }) => {
          if (operation === 'update' && data.deletedAt && !originalDoc?.deletedAt) {
            await requireReachable(req, originalDoc.id);
          }

          return data;
        },
        ...(collection.hooks?.beforeChange ?? []),
      ],
      afterChange: [
        ...(collection.hooks?.afterChange ?? []),
        async ({ doc, operation, previousDoc, req }) => {
          if (operation !== 'update' || !doc.deletedAt || previousDoc?.deletedAt) return doc;

          for (const { id } of await vmsOf(req, slug, doc.id)) {
            const vm = await req.frogbot.vm.inspect({ req, id });

            if (vm.state === 'running' || vm.state === 'paused') await stopKeepingWork(req, vm);
          }

          return doc;
        },
      ],
      beforeDelete: [
        ({ id, req }) => requireReachable(req, id),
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
 * something else too. When a VM's server can't be reached, the chat's trash or delete fails before anything changes, so
 * it can be retried.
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

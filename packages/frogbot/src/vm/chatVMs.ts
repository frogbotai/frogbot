import type { DocID } from '../collections/config/types.js';
import type { Where } from '../types/payload.js';
import type { FrogBotRequest } from '../types/request.js';
import type { UnsavedWork, VM } from './types.js';
import { unsavedWork } from './unsavedWork.js';

const PAGE_SIZE = 100;

type Chat = { id: DocID; title: string | null };

/** What permanently deleting a chat would lose with one of its VMs. `work` is `null` when the VM couldn't be checked. */
export type ChatVMWork = {
  chat: Chat;
  vm: { id: string; environment: string | null };
  work: UnsavedWork | null;
};

/** The VMs that belong to the chat and nothing else, which its trash stops and its delete deletes. */
export async function vmsOf(req: FrogBotRequest, collection: string, id: DocID): Promise<VM[]> {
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

async function findChats(
  req: FrogBotRequest,
  collection: string,
  query: { where: Where; trash: boolean; overrideAccess: boolean },
) {
  const { docs } = await req.frogbot.find({
    collection,
    ...query,
    depth: 0,
    limit: 0,
    pagination: false,
    req,
  });

  return docs as { id: DocID; title?: string | null; parentChat?: DocID | null }[];
}

/** The VMs of the chats, and of the consulted agents' chats under them, which are trashed and deleted with them. */
export async function vmsUnder(
  req: FrogBotRequest,
  collection: string,
  chats: readonly Chat[],
): Promise<{ chat: Chat; vm: VM }[]> {
  const found: { chat: Chat; vm: VM }[] = [];
  let level = chats.map((chat) => ({ id: chat.id, chat }));

  while (level.length > 0) {
    for (const { id, chat } of level) {
      found.push(...(await vmsOf(req, collection, id)).map((vm) => ({ chat, vm })));
    }

    const parents = new Map(level.map(({ id, chat }) => [String(id), chat]));
    const consults = await findChats(req, collection, {
      where: { parentChat: { in: level.map(({ id }) => id) } },
      trash: true,
      overrideAccess: true,
    });

    level = consults.flatMap(({ id, parentChat }) => {
      const chat = parents.get(String(parentChat));

      return chat ? [{ id, chat }] : [];
    });
  }

  return found;
}

/**
 * What permanently deleting the chats that match `where` would lose, for each VM deleted with them. Only chats the
 * request's user may read count. A VM whose machine is gone has nothing left to lose, so it is left out.
 */
export async function unsavedChatWork({
  req,
  trash,
  where,
}: {
  req: FrogBotRequest;
  trash: boolean;
  where: Where;
}): Promise<ChatVMWork[]> {
  const { chat: config, vm: adapter } = req.frogbot.config;

  if (!adapter || !config.enabled) return [];

  const chats = await findChats(req, config.chatsSlug, { where, trash, overrideAccess: false });
  const vms = await vmsUnder(
    req,
    config.chatsSlug,
    chats.map(({ id, title }) => ({ id, title: title ?? null })),
  );

  const ids = vms.flatMap(({ chat, vm }) => {
    const id = vm.contextRefs[0]?.id;

    return id && id !== String(chat.id) ? [id] : [];
  });

  const threads = ids.length
    ? await findChats(req, config.chatsSlug, {
        where: { id: { in: ids }, kind: { equals: 'thread' } },
        trash: true,
        overrideAccess: false,
      })
    : [];

  const labels = new Map(
    threads.map(({ id, title }) => [String(id), { id, title: title ?? null }]),
  );

  return Promise.all(
    vms
      .filter(({ vm }) => vm.binding && vm.state !== 'lost')
      .map(async ({ chat, vm }) => ({
        chat: labels.get(vm.contextRefs[0].id) ?? chat,
        vm: { id: vm.id, environment: vm.environment },
        work: await unsavedWork(req, vm),
      })),
  );
}

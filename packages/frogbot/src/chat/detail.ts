import type { ChatDetail } from '@frogbotai/protocol';

import type { FrogBotRequest } from '../types/request.js';

/** The Payload preference key a person's chat detail level is saved under. */
export const CHAT_DETAIL_PREFERENCE = 'chat-detail';

const details: readonly unknown[] = ['verbose', 'normal', 'focus'] satisfies ChatDetail[];

function isChatDetail(value: unknown): value is ChatDetail {
  return details.includes(value);
}

/** The detail level the request's user picked in the chat, if any. */
export async function savedChatDetail({
  req,
}: {
  req: FrogBotRequest;
}): Promise<ChatDetail | undefined> {
  if (!req.user) return undefined;

  const { docs } = await req.frogbot.find({
    collection: 'payload-preferences',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    req,
    where: {
      and: [
        { key: { equals: CHAT_DETAIL_PREFERENCE } },
        { 'user.relationTo': { equals: req.user.collection } },
        { 'user.value': { equals: req.user.id } },
      ],
    },
  });

  const value = (docs[0] as { value?: unknown } | undefined)?.value;

  return isChatDetail(value) ? value : undefined;
}

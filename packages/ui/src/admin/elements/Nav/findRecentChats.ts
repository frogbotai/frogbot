import { PERSON_CHATS } from 'frogbot/internal';
import type { Payload, PayloadRequest } from 'payload';

import type { ChatDocument } from '../../../chat/adapter.js';

/** The person's newest chats, or one agent's, for the sidebar to show before its first refresh. */
export async function findRecentChats({
  agent,
  chatsSlug,
  limit,
  payload,
  req,
}: {
  agent?: string;
  chatsSlug: string;
  limit: number;
  payload: Payload;
  req: PayloadRequest;
}): Promise<ChatDocument[]> {
  const { docs } = await payload.find({
    collection: chatsSlug,
    depth: 0,
    limit,
    overrideAccess: false,
    req,
    sort: '-lastMessageAt',
    where: agent ? { and: [PERSON_CHATS, { agent: { equals: agent } }] } : PERSON_CHATS,
  });

  return docs.map(({ id, agent, lastMessageAt, title }) => ({ id, agent, lastMessageAt, title }));
}

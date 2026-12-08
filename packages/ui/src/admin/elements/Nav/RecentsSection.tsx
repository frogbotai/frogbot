import { getCachedFrogBot } from 'frogbot';
import { PERSON_CHATS } from 'frogbot/internal';
import type { PayloadRequest, ServerProps } from 'payload';
import { formatAdminURL } from 'payload/shared';

import type { ChatDocument } from '../../../chat/adapter.js';
import { NavSection } from '../../../nav/NavSection.js';
import { RecentsSectionClient } from './RecentsSection.client.js';

export type RecentsSectionProps = { req?: PayloadRequest } & ServerProps;

export async function RecentsSection({ payload, req }: RecentsSectionProps) {
  const chat = getCachedFrogBot()?.config.chat;
  const chatsSlug = chat?.enabled ? chat.chatsSlug : '';
  const messagesSlug = chat?.enabled ? chat.messagesSlug : '';
  let recents: ChatDocument[] = [];
  let collectionPath = '';

  if (chat?.enabled && req?.user) {
    const result = await payload.find({
      collection: chat.chatsSlug,
      depth: 0,
      limit: 30,
      overrideAccess: false,
      req,
      sort: '-lastMessageAt',
      where: PERSON_CHATS,
    });

    collectionPath = formatAdminURL({
      adminRoute: payload.config.routes.admin,
      path: `/collections/${chat.chatsSlug}`,
    });

    recents = result.docs.map((doc) => ({
      id: doc.id,
      title: typeof doc.title === 'string' && doc.title ? doc.title : 'Untitled',
      agent: typeof doc.agent === 'string' ? doc.agent : '',
      lastMessageAt: typeof doc.lastMessageAt === 'string' ? doc.lastMessageAt : null,
    }));
  }

  return (
    <NavSection id="recents" rail={false} title="Recents">
      <RecentsSectionClient
        chatsSlug={chatsSlug}
        collectionPath={collectionPath}
        messagesSlug={messagesSlug}
        recents={recents}
      />
    </NavSection>
  );
}

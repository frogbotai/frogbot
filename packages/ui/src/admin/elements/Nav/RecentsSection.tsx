import { getCachedFrogBot } from 'frogbot';
import type { PayloadRequest, ServerProps } from 'payload';
import { formatAdminURL } from 'payload/shared';

import { NavSection } from '../../../nav/NavSection.js';
import { findRecentChats } from './findRecentChats.js';
import { RecentsSectionClient } from './RecentsSection.client.js';

export type RecentsSectionProps = { req?: PayloadRequest } & ServerProps;

/** The sidebar's Recents section. It shows nothing when chat is off or nobody is signed in. */
export async function RecentsSection({ payload, req }: RecentsSectionProps) {
  const chat = getCachedFrogBot()?.config.chat;

  if (!chat?.enabled || !req?.user) return null;

  const { chatsSlug } = chat;
  const collectionPath = formatAdminURL({
    adminRoute: payload.config.routes.admin,
    path: `/collections/${chatsSlug}`,
  });

  const recents = await findRecentChats({ chatsSlug, limit: 30, payload, req });

  return (
    <NavSection id="recents" title="Recents">
      <RecentsSectionClient
        chatsSlug={chatsSlug}
        collectionPath={collectionPath}
        recents={recents}
      />
    </NavSection>
  );
}

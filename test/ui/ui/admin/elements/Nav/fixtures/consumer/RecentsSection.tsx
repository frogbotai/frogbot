import { NavSection } from '@frogbotai/ui';
import { RecentsSectionClient } from '@frogbotai/ui/admin';
import { getCachedFrogBot } from 'frogbot';
import type { PayloadRequest, ServerProps } from 'payload';
import { formatAdminURL } from 'payload/shared';

export type RecentsSectionProps = { req?: PayloadRequest } & ServerProps;

export async function RecentsSection({ payload, req }: RecentsSectionProps) {
  const chat = getCachedFrogBot()?.config.chat;

  if (!chat?.enabled || !req?.user) return null;

  const { chatsSlug } = chat;
  const { docs } = await payload.find({
    collection: chatsSlug,
    depth: 0,
    limit: 30,
    overrideAccess: false,
    req,
    sort: '-lastMessageAt',
  });

  const collectionPath = formatAdminURL({
    adminRoute: payload.config.routes.admin,
    path: `/collections/${chatsSlug}`,
  });

  const recents = docs.map(({ id, agent, lastMessageAt, title }) => ({
    id,
    agent,
    lastMessageAt,
    title,
  }));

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

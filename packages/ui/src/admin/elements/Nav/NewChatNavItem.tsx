import { getCachedFrogBot } from 'frogbot';
import { attachRegisteredFrogBot, listAgents } from 'frogbot/internal';
import type { PayloadRequest, ServerProps } from 'payload';
import { formatAdminURL } from 'payload/shared';

import { SidebarNavLink } from '../../../nav/AppSidebar.js';

export type NewChatNavItemProps = { req?: PayloadRequest } & ServerProps;

/**
 * The sidebar's New chat item, in the default `admin.components.navItems`: it opens a new chat with
 * the agent picker. It shows only when chat is on and the person can chat with an agent.
 */
export async function NewChatNavItem({ payload, req }: NewChatNavItemProps) {
  const chat = getCachedFrogBot()?.config.chat;

  if (!chat?.enabled || !req?.user || !payload) return null;

  const agents = await listAgents({ req: attachRegisteredFrogBot(req) });

  if (agents.length === 0) return null;

  return (
    <SidebarNavLink
      item={{
        icon: 'pencil-edit',
        label: 'New chat',
        path: formatAdminURL({
          adminRoute: payload.config.routes.admin,
          path: `/collections/${chat.chatsSlug}/create`,
        }),
      }}
    />
  );
}

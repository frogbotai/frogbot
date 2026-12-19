import { getCachedFrogBot } from 'frogbot';
import { attachRegisteredFrogBot, listAgents, PERSON_CHATS } from 'frogbot/internal';
import type { PayloadRequest, ServerProps } from 'payload';
import { formatAdminURL } from 'payload/shared';

import type { ChatDocument } from '../../../chat/adapter.js';
import { NavSection } from '../../../nav/NavSection.js';
import { AgentsSectionClient, type AgentsSectionLink } from './AgentsSection.client.js';

export type AgentsSectionProps = { req?: PayloadRequest } & ServerProps;

/** How many of the open agent's chats the section lists under it. */
export const AGENT_RECENTS_LIMIT = 10;

function openAgentSlug(params: ServerProps['params']): string | undefined {
  const segments = params?.segments;

  return Array.isArray(segments) && segments[0] === 'agents' ? segments[1] : undefined;
}

/**
 * The sidebar's Agents section, in the default `admin.components.navSections`: a link to each agent
 * page the person can use, with the open agent's recent chats under it. It shows nothing when no
 * agent has a page.
 */
export async function AgentsSection({ params, payload, req }: AgentsSectionProps) {
  const chat = getCachedFrogBot()?.config.chat;

  if (!chat?.enabled || !req?.user || !payload) return null;

  const pages = await listAgents({ pages: true, req: attachRegisteredFrogBot(req) });

  if (pages.length === 0) return null;

  const adminRoute = payload.config.routes.admin;
  const open = openAgentSlug(params);
  let recents: ChatDocument[] = [];

  if (open && pages.some(({ slug }) => slug === open)) {
    const result = await payload.find({
      collection: chat.chatsSlug,
      depth: 0,
      limit: AGENT_RECENTS_LIMIT,
      overrideAccess: false,
      req,
      sort: '-lastMessageAt',
      where: { and: [PERSON_CHATS, { agent: { equals: open } }] },
    });

    recents = result.docs.map((doc) => ({
      id: doc.id,
      title: typeof doc.title === 'string' && doc.title ? doc.title : 'Untitled',
      agent: open,
      lastMessageAt: typeof doc.lastMessageAt === 'string' ? doc.lastMessageAt : null,
    }));
  }

  const agents: AgentsSectionLink[] = pages.map(({ profile, slug }) => ({
    slug,
    label: profile?.name ?? slug,
    path: formatAdminURL({ adminRoute, path: `/agents/${encodeURIComponent(slug)}` }),
    ...(profile?.avatar ? { avatar: profile.avatar } : {}),
  }));

  return (
    <NavSection id="agents" title="Agents">
      <AgentsSectionClient
        agents={agents}
        chatsSlug={chat.chatsSlug}
        messagesSlug={chat.messagesSlug}
        openAgent={open}
        recents={recents}
      />
    </NavSection>
  );
}

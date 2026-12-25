'use client';

import { useConfig } from '@payloadcms/ui';
import { useMemo } from 'react';

import type { ChatDocument, ChatPlatformAdapter } from '../../../chat/adapter.js';
import { ChatHistoryActions } from '../../../chat/chat-history-actions.js';
import { createRestChatAdapter } from '../../../chat/rest/adapter.js';
import { cookieFetch } from '../../../chat/rest/auth.js';
import { useChats } from '../../../chat/use-chats.js';
import BrandFrogBotHeadIcon from '../../../icons/icons/BrandFrogBotHeadIcon.js';
import { useNavAdapter } from '../../../nav/adapter.js';
import { NavItem } from '../../../nav/NavItem.js';
import { useNotify } from '../../views/notify.js';

/** One agent page in the sidebar's Agents section. */
export type AgentsSectionLink = {
  avatar?: string;
  label: string;
  path: string;
  slug: string;
};

export type AgentsSectionClientProps = {
  agents: AgentsSectionLink[];
  chatsSlug: string;
  /** The agent whose page the server rendered, which `recents` belong to. */
  openAgent?: string;
  recents: ChatDocument[];
};

const RECENTS_LIMIT = 10;

function within(pathname: string, path: string) {
  return pathname === path || pathname.startsWith(`${path}/`);
}

function AgentAvatar({ avatar }: { avatar?: string }) {
  return avatar ? (
    <img alt="" className="frogbot-agents-section__avatar" src={avatar} />
  ) : (
    <BrandFrogBotHeadIcon className="frogbot-agents-section__avatar" size={20} />
  );
}

function AgentRecents({
  adapter,
  agent,
  initial,
}: {
  adapter: ChatPlatformAdapter;
  agent: AgentsSectionLink;
  initial: ChatDocument[] | undefined;
}) {
  const { navigate, pathname } = useNavAdapter();
  const notify = useNotify();
  const chats = useChats({
    adapter,
    agent: agent.slug,
    limit: RECENTS_LIMIT,
    ...(initial
      ? {
          initialData: {
            docs: initial,
            page: 1,
            totalDocs: initial.length,
            totalPages: 1,
            hasNextPage: false,
            hasPrevPage: false,
          },
        }
      : {}),
    revalidate: true,
  });

  const docs = chats.docs ?? initial ?? [];

  if (docs.length === 0) return null;

  return (
    <div className="fb-recent-chats__items frogbot-agents-section__recents">
      {docs.map((recent) => {
        const path = `${agent.path}/${encodeURIComponent(String(recent.id))}`;

        return (
          <ChatHistoryActions
            adapter={adapter}
            chat={recent}
            key={recent.id}
            onDeleted={() => {
              if (within(pathname, path)) navigate(agent.path);
            }}
            onError={(error) => notify.error(error)}
          >
            <div className="fb-recent-chats__item">
              <NavItem
                label={recent.title || 'Untitled'}
                labelClassName="fb-chat-row-actions__label"
                path={path}
              />
            </div>
          </ChatHistoryActions>
        );
      })}
    </div>
  );
}

/** The Agents section's links, with the open agent's chats kept fresh under it. */
export function AgentsSectionClient({
  agents,
  chatsSlug,
  openAgent,
  recents,
}: AgentsSectionClientProps) {
  const { config } = useConfig();
  const { pathname } = useNavAdapter();
  const adapter = useMemo(
    () =>
      createRestChatAdapter({
        apiBase: config.routes.api,
        fetch: cookieFetch(),
        chatsSlug,
      }),
    [chatsSlug, config.routes.api],
  );

  return (
    <div className="frogbot-agents-section">
      {agents.map((agent) => {
        const active = within(pathname, agent.path);

        return (
          <div className="frogbot-agents-section__agent" key={agent.slug}>
            <NavItem
              active={active}
              className="fb-slide-right-1"
              icon={<AgentAvatar avatar={agent.avatar} />}
              label={agent.label}
              path={agent.path}
            />
            {active ? (
              <AgentRecents
                adapter={adapter}
                agent={agent}
                initial={agent.slug === openAgent ? recents : undefined}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

'use client';

import type { ReactNode } from 'react';

import { Button } from '../components/button.js';
import BranchIcon from '../icons/icons/BranchIcon.js';

function ComposerNotice({
  children,
  className,
  description,
  title,
}: {
  children?: ReactNode;
  className?: string;
  description: string;
  title: string;
}) {
  return (
    <div className={`fb-composer-notice${className ? ` ${className}` : ''}`}>
      <div className="fb-composer-notice__text">
        <p className="fb-composer-notice__title">{title}</p>
        <p className="fb-composer-notice__description">{description}</p>
      </div>
      {children}
    </div>
  );
}

export type ChannelConversationNoticeProps = {
  channelLabel: string;
  branching?: boolean;
  className?: string;
  onBranch?: () => void;
};

export function ChannelConversationNotice({
  branching = false,
  channelLabel,
  className,
  onBranch,
}: ChannelConversationNoticeProps) {
  return (
    <ComposerNotice
      className={className}
      title={`This conversation happens in ${channelLabel}.`}
      description="Continue it there, or branch it into a new chat."
    >
      {onBranch && (
        <Button type="button" variant="secondary" size="sm" disabled={branching} onClick={onBranch}>
          <BranchIcon className="fb-composer-notice__icon" />
          Branch
        </Button>
      )}
    </ComposerNotice>
  );
}

export type AgentUnavailableNoticeProps = {
  /** Where New chat goes. Without it, the notice offers no New chat link. */
  newChatHref?: string;
  /**
   * Opens New chat in the app, such as with a client-side route change. A plain click calls
   * it instead of following `newChatHref`; a modified click, such as Cmd-click, still opens the
   * link normally.
   */
  onNewChat?: () => void;
};

/**
 * Replaces the composer on a chat whose agent the person can no longer chat with: the agent is
 * now `mode: 'subagent'`, was removed, or is no longer accessible to them.
 */
export function AgentUnavailableNotice({ newChatHref, onNewChat }: AgentUnavailableNoticeProps) {
  return (
    <ComposerNotice
      title="This chat is read-only."
      description="Its agent isn't available to you anymore. Start a new chat to keep going."
    >
      {newChatHref ? (
        <Button asChild variant="secondary" size="sm">
          <a
            href={newChatHref}
            onClick={(event) => {
              if (
                !onNewChat ||
                event.defaultPrevented ||
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              ) {
                return;
              }

              event.preventDefault();
              onNewChat();
            }}
          >
            New chat
          </a>
        </Button>
      ) : null}
    </ComposerNotice>
  );
}

/** Replaces the composer on New chat when the person may chat with no agent. */
export function NoAgentsNotice() {
  return (
    <ComposerNotice
      title="No agents are available to you yet."
      description="Ask an admin to give you access to an agent, then come back to start a chat."
    />
  );
}

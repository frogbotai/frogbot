'use client';

import { Button } from '../components/button.js';
import BranchIcon from '../icons/icons/BranchIcon.js';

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
    <div className={noticeClassName(className)}>
      <div className="fb-channel-notice__text">
        <p className="fb-channel-notice__title">This conversation happens in {channelLabel}.</p>
        <p className="fb-channel-notice__description">
          Continue it there, or branch it into a new chat.
        </p>
      </div>
      {onBranch && (
        <Button type="button" variant="secondary" size="sm" disabled={branching} onClick={onBranch}>
          <BranchIcon className="fb-channel-notice__icon" />
          Branch
        </Button>
      )}
    </div>
  );
}

export type AgentUnavailableNoticeProps = {
  className?: string;
  /** Where New chat goes. Without it, the notice offers no New chat link. */
  newChatHref?: string;
  /**
   * Opens New chat in the app, such as with a client-side route change. A plain click calls
   * it instead of following `newChatHref`; a modified click, such as Cmd-click, still opens the
   * link normally.
   */
  onNewChat?: () => void;
};

function noticeClassName(className: string | undefined) {
  return className ? `fb-channel-notice ${className}` : 'fb-channel-notice';
}

/**
 * Replaces the composer on a chat whose agent the person can no longer chat with: the agent is
 * now `mode: 'subagent'`, was removed, or is no longer accessible to them.
 */
export function AgentUnavailableNotice({
  className,
  newChatHref,
  onNewChat,
}: AgentUnavailableNoticeProps) {
  return (
    <div className={noticeClassName(className)}>
      <div className="fb-channel-notice__text">
        <p className="fb-channel-notice__title">This chat is read-only.</p>
        <p className="fb-channel-notice__description">
          Its agent isn&apos;t available to you anymore. Start a new chat to keep going.
        </p>
      </div>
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
    </div>
  );
}

export type NoAgentsNoticeProps = {
  className?: string;
};

/** Replaces the composer on New chat when the person may chat with no agent. */
export function NoAgentsNotice({ className }: NoAgentsNoticeProps) {
  return (
    <div className={noticeClassName(className)}>
      <div className="fb-channel-notice__text">
        <p className="fb-channel-notice__title">No agents are available to you yet.</p>
        <p className="fb-channel-notice__description">
          Ask an admin to give you access to an agent, then come back to start a chat.
        </p>
      </div>
    </div>
  );
}

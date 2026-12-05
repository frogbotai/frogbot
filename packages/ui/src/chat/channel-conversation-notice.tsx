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
    <div className={className ? `fb-channel-notice ${className}` : 'fb-channel-notice'}>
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

export function AgentUnavailableNotice({ newChatHref }: { newChatHref?: string }) {
  return (
    <div className="fb-channel-notice">
      <div className="fb-channel-notice__text">
        <p className="fb-channel-notice__title">You can read this chat, but not continue it.</p>
        <p className="fb-channel-notice__description">
          Its agent isn&apos;t available to you in chat anymore.
        </p>
      </div>
      {newChatHref ? (
        <Button asChild variant="secondary" size="sm">
          <a href={newChatHref}>New chat</a>
        </Button>
      ) : null}
    </div>
  );
}

export function NoAgentsNotice() {
  return (
    <div className="fb-channel-notice">
      <div className="fb-channel-notice__text">
        <p className="fb-channel-notice__title">No agents are available to you yet.</p>
        <p className="fb-channel-notice__description">Ask an admin for access.</p>
      </div>
    </div>
  );
}

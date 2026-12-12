'use client';

import type { ReactNode } from 'react';

export type ChatTitleProps = {
  /** The agent picker, or nothing when there is no agent to choose. */
  agentPicker?: ReactNode;
  /** The open chat's title; nothing for a new chat. */
  title?: string;
};

/** The default chat title: the agent picker, then the open chat's title. */
export function ChatTitle({ agentPicker, title }: ChatTitleProps) {
  const text = title ?? (agentPicker ? undefined : 'New chat');

  return (
    <div className={`fb-chat-title${agentPicker ? ' fb-chat-title--picker' : ''}`}>
      {agentPicker}
      {agentPicker && text && (
        <span className="fb-chat-title__separator" aria-hidden="true">
          /
        </span>
      )}
      {text && <span className="fb-chat-title__text">{text}</span>}
    </div>
  );
}

'use client';

import { useStepNav } from '@payloadcms/ui';
import { type ComponentType, type ReactNode, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import type { ChatDocument, ChatPlatformAdapter } from '../../../chat/adapter.js';
import { ChatTitle as DefaultChatTitle, type ChatTitleProps } from '../../../chat/chat-title.js';
import { useChatDocument } from '../../../chat/use-chats.js';

type ChatStepNavProps = {
  adapter: ChatPlatformAdapter;
  agentPicker?: ReactNode;
  chatId: string | number | undefined;
  ChatTitle?: ComponentType<ChatTitleProps>;
  initialChat: ChatDocument | undefined;
  loading?: boolean;
};

/**
 * Puts the chat's title, the agent picker and the open chat's name by default, in the admin's top
 * bar in place of its breadcrumbs. The bar renders an empty slot, and the title is portaled into it
 * so it keeps the chat's context.
 */
export function ChatStepNav({
  adapter,
  agentPicker,
  chatId,
  ChatTitle = DefaultChatTitle,
  initialChat,
  loading = false,
}: ChatStepNavProps) {
  const { setStepNav, stepNav } = useStepNav();
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  const { chat } = useChatDocument({
    adapter,
    chatId,
    initialData: initialChat,
    revalidate: chatId !== undefined,
  });

  const title = chatId === undefined ? undefined : chat?.title?.trim() || 'Untitled';
  const loaded = chatId === undefined || chat !== undefined;

  const label = useMemo(() => <ChatTitleSlot onSlot={setSlot} title={title} />, [title]);

  useEffect(() => {
    if (stepNav.length === 1 && stepNav[0]?.label === label) return;

    setStepNav([{ label }]);
  }, [label, setStepNav, stepNav]);

  return slot && !loading
    ? createPortal(<ChatTitle agentPicker={agentPicker} title={loaded ? title : undefined} />, slot)
    : null;
}

function ChatTitleSlot({
  onSlot,
}: {
  onSlot: (node: HTMLElement | null) => void;
  title: string | undefined;
}) {
  return <span ref={onSlot} className="fb-chat-title-slot" />;
}

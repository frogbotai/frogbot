'use client';

import { getTranslation } from '@payloadcms/translations';
import { useConfig, usePathname, useStepNav, useTranslation } from '@payloadcms/ui';
import { useEffect, useMemo, useRef } from 'react';

import type { ChatDocument, ChatPlatformAdapter } from '../../../chat/adapter.js';
import { useChatDocument } from '../../../chat/use-chats.js';

type ChatStepNavProps = {
  adapter: ChatPlatformAdapter;
  chatId: string | number | undefined;
  chatsSlug: string;
  documentPath: string;
  initialChat: ChatDocument | undefined;
};

export function ChatStepNav({
  adapter,
  chatId,
  chatsSlug,
  documentPath,
  initialChat,
}: ChatStepNavProps) {
  const { setStepNav } = useStepNav();
  const threadOpen = chatId !== undefined;

  useEffect(() => {
    if (!threadOpen) setStepNav([]);
  }, [setStepNav, threadOpen]);

  if (!threadOpen) return null;

  return (
    <ChatStepNavInner
      adapter={adapter}
      chatId={chatId}
      chatsSlug={chatsSlug}
      documentPath={documentPath}
      initialChat={initialChat}
    />
  );
}

function ChatStepNavInner({
  adapter,
  chatId,
  chatsSlug,
  documentPath,
  initialChat,
}: ChatStepNavProps & { chatId: string | number }) {
  const pathname = usePathname();
  const { i18n } = useTranslation();
  const { getEntityConfig } = useConfig();
  const { setStepNav, stepNav } = useStepNav();
  const chatsLabel = getTranslation(
    getEntityConfig({ collectionSlug: chatsSlug }).labels.plural,
    i18n,
  );

  const { chat } = useChatDocument({
    adapter,
    chatId,
    initialData: initialChat,
    revalidate: true,
  });

  const loaded = chat !== undefined;
  const title = chat?.title?.trim() || 'Untitled';

  const wanted = useMemo<{ label: string; url?: string }[]>(() => {
    const chats = { label: chatsLabel, url: documentPath };

    return loaded ? [chats, { label: title }] : [chats];
  }, [chatsLabel, documentPath, loaded, title]);

  const labelledPath = useRef<string | undefined>(undefined);

  useEffect(() => {
    const current = stepNav ?? [];
    const same =
      current.length === wanted.length &&
      wanted.every(
        (item, index) => current[index]?.label === item.label && current[index]?.url === item.url,
      );

    if (same && labelledPath.current === pathname) return;

    labelledPath.current = pathname;
    setStepNav(wanted);
  }, [pathname, setStepNav, stepNav, wanted]);

  return null;
}

'use client';

import type { ComponentType } from 'react';

import type { ChatProps } from '../../../chat/chat.js';
import { usePanelContextParts } from '../../../chat/panel/entries.js';

/**
 * The chat with what its side panel shows sent as context, a removable chip in the composer: only
 * an entry the panel has a view for, once its content named it (an artifact once it has loaded).
 */
export function ChatWithPanelContext({
  ChatComponent,
  ...props
}: ChatProps & { ChatComponent: ComponentType<ChatProps> }) {
  return <ChatComponent {...props} contextParts={usePanelContextParts()} />;
}

/** The record an admin edit page link points at, when `known` has its collection. */
export function recordFromAdminHref({
  href,
  known,
  prefix,
}: {
  href: string;
  known: (collection: string) => boolean;
  prefix: string;
}) {
  let url: URL;
  let id: string;

  try {
    url = new URL(href, window.location.href);
  } catch {
    return undefined;
  }

  if (url.origin !== window.location.origin || !url.pathname.startsWith(prefix)) return undefined;

  const [collection, rawId, ...rest] = url.pathname.slice(prefix.length).split('/');

  if (!collection || !rawId || rest.length || rawId === 'create' || !known(collection)) {
    return undefined;
  }

  try {
    id = decodeURIComponent(rawId);
  } catch {
    return undefined;
  }

  return { collection, id };
}

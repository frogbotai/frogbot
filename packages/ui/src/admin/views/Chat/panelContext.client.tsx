'use client';

import { type ComponentType, useMemo } from 'react';

import type { ChatProps } from '../../../chat/chat.js';
import type { ChatContextPart } from '../../../chat/context-chips.js';
import { isNamedPanelEntry } from '../../../chat/panel/entries.js';
import { useSidePanel } from '../../../components/side-panel-host.js';

/**
 * The chat with what its side panel shows sent as context, a removable chip in the composer: only
 * an entry the panel has a view for, once its content named it.
 */
export function ChatWithPanelContext({
  ChatComponent,
  ...props
}: ChatProps & { ChatComponent: ComponentType<ChatProps> }) {
  const entry = useSidePanel()?.entry;

  const contextParts = useMemo<ChatContextPart[]>(
    () =>
      entry && entry.data === undefined && isNamedPanelEntry(entry)
        ? [
            {
              type: 'data-panel-context',
              data: { kind: entry.kind, id: entry.id, label: entry.label },
            },
          ]
        : [],
    [entry],
  );

  return <ChatComponent {...props} contextParts={contextParts} />;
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

'use client';

import { useConfig } from '@payloadcms/ui';
import { useMemo } from 'react';

import { type ChatDocument } from '../../../chat/adapter.js';
import { createRestChatAdapter } from '../../../chat/rest/adapter.js';
import { cookieFetch } from '../../../chat/rest/auth.js';
import { RecentChats } from '../../../nav/RecentChats.js';
import { useNotify } from '../../views/notify.js';

export type RecentsSectionClientProps = {
  chatsSlug: string;
  collectionPath: string;
  recents: ChatDocument[];
};

export function RecentsSectionClient({
  chatsSlug,
  collectionPath,
  recents,
}: RecentsSectionClientProps) {
  const { config } = useConfig();
  const notify = useNotify();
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
    <RecentChats
      adapter={adapter}
      chatPath={(id) => `${collectionPath}/${encodeURIComponent(String(id))}`}
      onError={(error) => notify.error(error)}
      recents={recents}
      viewAllPath={collectionPath}
    />
  );
}

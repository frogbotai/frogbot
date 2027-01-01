import { getCachedFrogBot } from 'frogbot';
import type { DocumentViewServerProps } from 'payload';
import { formatAdminURL } from 'payload/shared';

import { ChatViewClient } from './ChatView.client.js';
import { buildChatViewProps, loadChatThread, toInitialChat } from './chatViewProps.js';

export async function ChatView({ doc, payload, routeSegments, user }: DocumentViewServerProps) {
  const segments = routeSegments ?? [];
  const isDashboard = segments.length === 0;
  const [, collectionSlug, documentID, trashedID] = segments;
  const trashed = documentID === 'trash';
  const routeID = isDashboard ? 'create' : trashed ? trashedID : documentID;
  const frogbot = getCachedFrogBot();
  const chatsSlug = frogbot?.config.chat.enabled ? frogbot.config.chat.chatsSlug : undefined;
  const messagesSlug = frogbot?.config.chat.enabled ? frogbot.config.chat.messagesSlug : undefined;

  const componentProps = buildChatViewProps({ payload, user });

  if (
    !user ||
    (!isDashboard && collectionSlug !== chatsSlug) ||
    routeID === undefined ||
    !chatsSlug ||
    !messagesSlug
  ) {
    return null;
  }

  const documentPath = formatAdminURL({
    adminRoute: payload.config.routes.admin,
    path: `/collections/${chatsSlug}`,
  });

  if (routeID === 'create') {
    const agent = frogbot?.config.agents?.[0]?.slug;

    return agent ? (
      <ChatViewClient
        agent={agent}
        documentPath={documentPath}
        initialMessages={[]}
        {...componentProps}
      />
    ) : null;
  }

  const thread = await loadChatThread({ chatId: routeID, messagesSlug, payload, user });

  const initialChat = toInitialChat({ doc, id: routeID });

  return (
    <ChatViewClient
      agent={initialChat.agent}
      chatId={routeID}
      documentPath={documentPath}
      initialChat={initialChat}
      {...(trashed ? { trashed } : {})}
      {...thread}
      {...componentProps}
    />
  );
}

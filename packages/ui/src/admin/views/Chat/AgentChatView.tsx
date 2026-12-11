import { getCachedFrogBot } from 'frogbot';
import type { DocumentViewServerProps } from 'payload';

import { ChatViewClient } from './ChatView.client.js';
import { buildChatViewProps, loadChatThread, toInitialChat } from './chatViewProps.js';

export type AgentChatViewProps = Pick<DocumentViewServerProps, 'payload' | 'user'> & {
  /** The agent the chat is locked to. */
  agent: string;
  /** The page's path: a new chat opens here, and an open chat at `<basePath>/<chatId>`. */
  basePath: string;
  /** The open chat, or none for a new one. */
  chatId?: string;
  /** Called when `chatId` is missing, hidden from the person, or another agent's chat; by default
   *  the view renders nothing. */
  notFound?: () => never;
};

/**
 * The admin chat locked to one agent: no agent picker, the agent's home on a new chat, and URLs
 * under `basePath`. FrogBot's agent pages render it, and a plugin can render it on its own route.
 */
export async function AgentChatView({
  agent,
  basePath,
  chatId,
  notFound,
  payload,
  user,
}: AgentChatViewProps) {
  const chat = getCachedFrogBot()?.config.chat;

  if (!chat?.enabled || !user) return null;

  const componentProps = buildChatViewProps({ payload, user });

  if (chatId === undefined) {
    return (
      <ChatViewClient
        agent={agent}
        documentPath={basePath}
        initialMessages={[]}
        lockedAgent
        newChatPath={basePath}
        {...componentProps}
      />
    );
  }

  const doc = await payload.findByID({
    collection: chat.chatsSlug,
    depth: 0,
    disableErrors: true,
    id: chatId,
    overrideAccess: false,
    user,
  });

  if (!doc || doc.agent !== agent) return notFound ? notFound() : null;

  const thread = await loadChatThread({
    chatId,
    messagesSlug: chat.messagesSlug,
    payload,
    user,
  });

  return (
    <ChatViewClient
      agent={agent}
      chatId={chatId}
      documentPath={basePath}
      initialChat={toInitialChat({ doc, id: chatId })}
      lockedAgent
      newChatPath={basePath}
      {...thread}
      {...componentProps}
    />
  );
}

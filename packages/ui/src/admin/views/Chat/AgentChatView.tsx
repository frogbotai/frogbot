import { type AgentInstance, type FrogBotRequest, getCachedFrogBot } from 'frogbot';
import { canUseAgent, toPayloadRequest } from 'frogbot/internal';

import { ChatViewClient } from './ChatView.client.js';
import { buildChatViewProps, loadChatThread, toInitialChat } from './chatViewProps.js';

export type AgentChatViewProps = {
  /** The agent the chat is locked to. */
  agent: string;
  /** The page's path: a new chat opens here, and an open chat at `<basePath>/<chatId>`. */
  basePath: string;
  /** The open chat, or none for a new one. */
  chatId?: string;
  /** Called when the person can't chat with the agent, or `chatId` is missing, hidden from them, or
   *  another agent's chat. A view passes its `server.notFound`. */
  notFound: () => never;
  /** The FrogBot request of the page being rendered. */
  req: FrogBotRequest;
};

/**
 * The admin chat locked to one agent: no agent picker, the agent's home on a new chat, and URLs
 * under `basePath`. It answers not found unless the person can chat with the agent, by the same
 * check as `POST /api/agents/<slug>`. FrogBot's agent pages render it, and a plugin can render it on
 * its own route.
 */
export async function AgentChatView({
  agent: slug,
  basePath,
  chatId,
  notFound,
  req,
}: AgentChatViewProps) {
  const chat = getCachedFrogBot()?.config.chat;
  const { payload, user } = toPayloadRequest(req);

  if (!chat?.enabled || !user) return null;

  const agents: Record<string, AgentInstance> = req.frogbot.agents;
  const agent = Object.hasOwn(agents, slug) ? agents[slug] : undefined;

  if (!agent || agent.config.mode === 'subagent' || !(await canUseAgent({ agent, req })).allowed) {
    return notFound();
  }

  const componentProps = buildChatViewProps({ payload, user });

  if (chatId === undefined) {
    return (
      <ChatViewClient
        agent={slug}
        documentPath={basePath}
        initialMessages={[]}
        lockedAgent
        newChatPath={basePath}
        {...componentProps}
      />
    );
  }

  let doc: Awaited<ReturnType<typeof payload.findByID>> | null = null;

  try {
    doc = await payload.findByID({
      collection: chat.chatsSlug,
      depth: 0,
      disableErrors: true,
      id: chatId,
      overrideAccess: false,
      user,
    });
  } catch (error) {
    req.frogbot.logger.error({ err: error, chatId }, '[frogbot] Loading the agent chat failed');
  }

  if (!doc || doc.agent !== slug) return notFound();

  const thread = await loadChatThread({
    chatId,
    messagesSlug: chat.messagesSlug,
    payload,
    user,
  });

  return (
    <ChatViewClient
      agent={slug}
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

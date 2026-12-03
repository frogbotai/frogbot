import type { UIMessage } from 'ai';

import { messagesConfig } from '../../chat/turn/messages.js';
import type { DocID } from '../../collections/config/types.js';
import { savedMemories } from '../../memory/prompt.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { PromptSections } from './sections.js';
import { noticeText } from './sections.js';

/** A chat's frozen system prompt, stored on the chat until the next compaction. */
export type ChatBaseline = {
  /** The latest compaction when the baseline was built: the ID of its checkpoint message. */
  compaction?: string;
  sections: PromptSections;
};

/** What a turn added before its user message, stored on that message and sent again on later turns. */
export type TurnContext = {
  /** The latest compaction when the turn ran. Its notices count only until the next one. */
  compaction?: string;
  /** Sections that changed since the baseline, as sent. */
  notices?: PromptSections;
  /** The recalled memories, as their rendered lines. */
  recalled?: { id: string; line: string }[];
};

/** The field on chats that holds the baseline. Hidden, and never readable or writable by clients. */
export const BASELINE_FIELD = 'instructions';

/** The field on messages that holds the turn context. Hidden, and never readable or writable by clients. */
export const TURN_CONTEXT_FIELD = 'context';

/** The turn context as one user message's text, or `undefined` when it adds nothing. Notices from an older compaction are left out. */
export function turnContextText(context: TurnContext, compaction?: string): string | undefined {
  const notices =
    context.compaction === compaction && context.notices && Object.keys(context.notices).length > 0
      ? [noticeText(context.notices)]
      : [];

  const recalled = context.recalled?.length
    ? [savedMemories(context.recalled.map(({ line }) => line))]
    : [];

  const blocks = [...notices, ...recalled];

  return blocks.length === 0 ? undefined : blocks.join('\n\n');
}

/** Each stored turn context of a chat, by message ID. */
export async function loadTurnContexts({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<Map<string, TurnContext>> {
  const { docs } = await req.frogbot.find({
    collection: messagesConfig(req).messagesSlug,
    where: { and: [{ chat: { equals: chatId } }, { [TURN_CONTEXT_FIELD]: { exists: true } }] },
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return new Map(
    (docs as { id: DocID; context?: TurnContext | null }[]).flatMap(({ id, context }) =>
      context ? [[String(id), context] as const] : [],
    ),
  );
}

export async function saveTurnContext({
  req,
  messageId,
  context,
}: {
  req: FrogBotRequest;
  messageId: string;
  context: TurnContext;
}): Promise<void> {
  await req.frogbot.update({
    collection: messagesConfig(req).messagesSlug,
    id: messageId,
    data: { [TURN_CONTEXT_FIELD]: context },
    depth: 0,
    req,
    overrideAccess: true,
  });
}

export async function loadBaseline({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<ChatBaseline | undefined> {
  const chat = (await req.frogbot.findByID({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as { instructions?: ChatBaseline | null } | null;

  return chat?.instructions ?? undefined;
}

export async function saveBaseline({
  req,
  chatId,
  baseline,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  baseline: ChatBaseline;
}): Promise<void> {
  await req.frogbot.update({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    data: { [BASELINE_FIELD]: baseline },
    depth: 0,
    req,
    overrideAccess: true,
  });
}

/** The messages with each stored turn context put back, as a user message, right before the message it was stored with. */
export function withTurnContexts({
  messages,
  contexts,
  compaction,
}: {
  messages: UIMessage[];
  contexts: ReadonlyMap<string, TurnContext>;
  compaction?: string;
}): UIMessage[] {
  if (contexts.size === 0) return messages;

  return messages.flatMap((message) => {
    const context = contexts.get(message.id);
    const text = context ? turnContextText(context, compaction) : undefined;

    return text === undefined
      ? [message]
      : [{ id: `context-${message.id}`, role: 'user', parts: [{ type: 'text', text }] }, message];
  });
}

import type { UIMessage } from 'ai';

import { messagesConfig } from '../../chat/turn/messages.js';
import type { DocID } from '../../collections/config/types.js';
import { savedMemories } from '../../memory/prompt.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { PromptSections } from './sections.js';
import { noticeText } from './sections.js';

/** A chat's frozen system prompt, stored on the chat until the next compaction or a turn by another author. */
export type ChatBaseline = {
  /** The latest compaction when the baseline was built: the ID of its checkpoint message. */
  compaction?: string;
  /** Whose run built it, from `contextActor`. */
  actor?: string;
  /** Whether the Memory section is the memory adapter's `context` text, which stays frozen with the baseline. */
  profile?: true;
  sections: PromptSections;
};

/** What a turn added before its user message, stored on that message and sent again on later turns. */
export type TurnContext = {
  /** The latest compaction when the turn ran. Its notices count only until the next one. */
  compaction?: string;
  /** Whose run made it, from `contextActor`. It is sent again only in that author's runs. */
  actor?: string;
  /** Sections that changed since the baseline, as sent. */
  notices?: PromptSections;
  /** The recalled memories, as their rendered lines. */
  recalled?: { id: string; line: string }[];
};

/** The field on chats that holds the baseline. Hidden, and never readable or writable by clients. */
export const BASELINE_FIELD = 'instructions';

/** The field on messages that holds the turn context. Hidden, and never readable or writable by clients. */
export const TURN_CONTEXT_FIELD = 'context';

/**
 * Who a run's prompt is built for: the signed-in user, else the channel author. A channel thread is one chat with
 * many authors, and each author's memories and instructions stay out of the others' runs.
 */
export function contextActor(req: FrogBotRequest): string | undefined {
  const user: { collection?: string; id: DocID } | null = req.user;

  if (user) return `user:${user.collection ?? ''}:${String(user.id)}`;

  const author = req.context.channel;

  return author ? `channel:${author.piece}:${author.author.id}` : undefined;
}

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

/** Each turn context stored in a chat by the run's author, by message ID. */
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

  const actor = contextActor(req);

  return new Map(
    (docs as { id: DocID; context?: TurnContext | null }[]).flatMap(({ id, context }) =>
      context && context.actor === actor ? [[String(id), context] as const] : [],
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

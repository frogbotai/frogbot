import type { ModelMessage, UIMessage } from 'ai';
import { generateId } from 'ai';

import { messagesConfig } from '../../chat/turn/messages.js';
import type { TurnActor } from '../../chat/turn/types.js';
import type { DocID } from '../../collections/config/types.js';
import { savedMemories } from '../../memory/prompt.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { PromptSections } from './sections.js';
import { noticeText } from './sections.js';

/** One author's frozen system prompt for a chat, stored on the chat until the next compaction or a build that drops part of it. */
export type ChatBaseline = {
  /** Unique per build. Notices count only against the baseline they were made for, and carry it as their token. */
  id: string;
  /** The latest compaction when the baseline was built: the ID of its checkpoint message. */
  compaction?: string;
  /** Whose run built it, from `contextActor`. */
  actor?: string;
  /** Whether the Memory section is the memory adapter's `context` text, which stays frozen with the baseline. */
  profile?: true;
  /** The memory scope IDs the run could read when it was built, from `scopeKey`. */
  scopes: string[];
  sections: PromptSections;
};

/** What a turn added before its user message, stored on that message and sent again on later turns. */
export type TurnContext = {
  /** The baseline the notices were made against. They are sent again only while it is the chat's baseline. */
  baseline?: string;
  /** Whose run made it, from `contextActor`. It is sent again only in that author's runs. */
  actor?: string;
  /** The lines added to each section since the baseline, as sent. */
  notices?: PromptSections;
  /** The recalled memories, as their rendered lines. A line is sent again only while the run can read its scope. */
  recalled?: { id: string; scopeId: string; line: string }[];
  /**
   * The chat repo's root instructions and skill list, fenced. It is sent only while its baseline is the chat's, so a new
   * baseline, after a compaction or any other rebuild, reads the repo again.
   */
  repo?: { text: string; checkouts?: { path: string; sha256: string }[] };
};

/** What decides which parts of a stored turn context are sent. */
export type TurnContextFilter = {
  /** The chat's current baseline: only notices made against it are sent. */
  baseline?: string;
  /** The memory scope IDs the run can read: only recalled lines from these are sent. */
  readable: ReadonlySet<string>;
  /** By message ID, the memories saved over, updated or forgotten in the chat after that message, whose lines stored on it are stale. */
  stale?: ReadonlyMap<string, ReadonlySet<string>>;
};

/** The scope IDs a baseline stores: deduped and sorted, so every build path compares the same list. */
export function scopeKey(scopes: readonly { scopeId: string }[]): string[] {
  return [...new Set(scopes.map(({ scopeId }) => scopeId))].sort();
}

/** The field on chats that holds each author's baseline, by `contextActor`. Hidden, and never readable or writable by clients. */
export const BASELINE_FIELD = 'instructions';

/** The field on messages that holds the turn context. Hidden, and never readable or writable by clients. */
export const TURN_CONTEXT_FIELD = 'context';

/**
 * Who a run's prompt is built for: the signed-in user, else the channel author. A channel thread is one chat with
 * many authors, and each author's memories and instructions stay out of the others' runs.
 */
export function contextActor(req: FrogBotRequest): string | undefined {
  const user: { collection?: string; id: DocID } | null = req.user;

  if (user) return actorKey({ user: { collection: user.collection ?? '', id: user.id } });

  const author = req.context.channel;

  return author
    ? actorKey({ user: null, channel: { piece: author.piece, id: author.author.id } })
    : undefined;
}

/** A stored message author as a `contextActor` key. */
export function actorKey(author: TurnActor): string | undefined {
  if (author.user) return `user:${author.user.collection}:${String(author.user.id)}`;

  return author.channel ? `channel:${author.channel.piece}:${author.channel.id}` : undefined;
}

/** The turn context stored on `message` as one user message's text, or `undefined` when it adds nothing. */
export function turnContextText(
  context: TurnContext,
  { baseline, readable, stale }: TurnContextFilter,
  message?: string,
): string | undefined {
  const changed = message === undefined ? undefined : stale?.get(message);
  const current = baseline !== undefined && context.baseline === baseline;

  const repo = current && context.repo ? [context.repo.text] : [];

  const notices =
    current && context.notices && Object.keys(context.notices).length > 0
      ? [noticeText(context.notices, baseline)]
      : [];

  const lines = (context.recalled ?? []).flatMap(({ id, scopeId, line }) =>
    readable.has(scopeId) && !changed?.has(id) ? [line] : [],
  );

  const blocks = [...repo, ...notices, ...(lines.length === 0 ? [] : [savedMemories(lines)])];

  return blocks.length === 0 ? undefined : blocks.join('\n\n');
}

/** The turn contexts the run's author stored on the given messages, by message ID. Reads only the `context` field. */
export async function loadTurnContexts({
  req,
  chatId,
  ids,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  ids: readonly string[];
}): Promise<Map<string, TurnContext>> {
  if (ids.length === 0) return new Map();

  const { docs } = await req.frogbot.find({
    collection: messagesConfig(req).messagesSlug,
    where: {
      and: [
        { chat: { equals: chatId } },
        { id: { in: [...ids] } },
        { [TURN_CONTEXT_FIELD]: { exists: true } },
      ],
    },
    select: { [TURN_CONTEXT_FIELD]: true },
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

const MAX_BASELINES = 8;

type StoredBaselines = Record<string, ChatBaseline>;

async function loadBaselines(req: FrogBotRequest, chatId: DocID): Promise<StoredBaselines> {
  const chat = (await req.frogbot.findByID({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    select: { [BASELINE_FIELD]: true },
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as { instructions?: StoredBaselines | null } | null;

  return chat?.instructions ?? {};
}

/** The run's author's baseline for the chat. */
export async function loadBaseline({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<ChatBaseline | undefined> {
  return (await loadBaselines(req, chatId))[contextActor(req) ?? ''];
}

/**
 * Stores the baseline as its author's, keeping the 7 other authors' most recently built ones, so a thread's authors
 * each keep a cached prefix.
 */
export async function saveBaseline({
  req,
  chatId,
  baseline,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  baseline: ChatBaseline;
}): Promise<void> {
  const key = baseline.actor ?? '';
  const others = Object.entries(await loadBaselines(req, chatId)).filter(
    ([actor]) => actor !== key,
  );

  await req.frogbot.update({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    data: {
      [BASELINE_FIELD]: Object.fromEntries([...others, [key, baseline]].slice(-MAX_BASELINES)),
    },
    depth: 0,
    req,
    overrideAccess: true,
  });
}

type TurnContextMark = { key: string; message: string; context: TurnContext };

const PLACEHOLDER_KEY = generateId();

function parseMark(text: string): Partial<TurnContextMark> | undefined {
  try {
    return JSON.parse(text) as Partial<TurnContextMark>;
  } catch {
    return undefined;
  }
}

function markOf(message: ModelMessage): TurnContextMark | undefined {
  if (message.role !== 'user' || typeof message.content === 'string') return undefined;

  const text = message.content[0]?.providerOptions?.frogbot?.turnContext;
  const mark = typeof text === 'string' ? parseMark(text) : undefined;

  return mark?.key === PLACEHOLDER_KEY ? (mark as TurnContextMark) : undefined;
}

/**
 * The messages with a placeholder for each stored turn context right before the message it was stored with. Which of
 * its parts are sent depends on the run's baseline and access, so `resolveTurnContexts` fills them in once those are known.
 * Each placeholder carries a key that never leaves the process, so a part a client sends can't pass for one.
 */
export function withTurnContexts({
  messages,
  contexts,
}: {
  messages: UIMessage[];
  contexts: ReadonlyMap<string, TurnContext>;
}): UIMessage[] {
  if (contexts.size === 0) return messages;

  return messages.flatMap((message) => {
    const context = contexts.get(message.id);

    if (!context) return [message];

    const mark: TurnContextMark = { key: PLACEHOLDER_KEY, message: message.id, context };
    const turnContext = JSON.stringify(mark);

    return [
      {
        id: `context-${message.id}`,
        role: 'user',
        parts: [
          {
            type: 'text',
            text: '',
            providerMetadata: { frogbot: { turnContext } },
          },
        ],
      },
      message,
    ];
  });
}

/** Whether a model message is a turn context placeholder from `withTurnContexts`. */
export function isTurnContext(message: ModelMessage): boolean {
  return markOf(message) !== undefined;
}

/** The turn contexts held by the placeholders in `messages`, by message ID. */
export function turnContextsOf(messages: readonly ModelMessage[]): Map<string, TurnContext> {
  return new Map(
    messages.flatMap((message) => {
      const mark = markOf(message);

      return mark ? [[mark.message, mark.context] as const] : [];
    }),
  );
}

/** Fills each placeholder with what the filter lets through, and drops the ones left empty. */
export function resolveTurnContexts(
  messages: readonly ModelMessage[],
  filter: TurnContextFilter,
): ModelMessage[] {
  return messages.flatMap((message): ModelMessage[] => {
    const mark = markOf(message);

    if (!mark) return [message];

    const text = turnContextText(mark.context, filter, mark.message);

    return text === undefined ? [] : [{ role: 'user', content: [{ type: 'text', text }] }];
  });
}

import { messagesConfig } from '../../chat/turn/messages.js';
import type { DocID } from '../../collections/config/types.js';
import type { FrogBotRequest } from '../../types/request.js';

/** How many consults deep a chain may go when `ai.chat.asks.depth` is unset. */
export const DEFAULT_ASK_DEPTH = 3;

type ChainChat = {
  id: DocID;
  agent?: string | null;
  kind?: string | null;
  parentChat?: DocID | { id: DocID } | null;
};

export type ConsultChain = {
  /** Consults above the chat: 0 for a person's own chat or a thread, 1 for a consult either started. */
  depth: number;
  /** The agents of the chat and every chat above it. */
  agents: ReadonlySet<string>;
  /** The chat's own agent. */
  agent?: string;
};

/** How many consults one run may have going at once when `ai.chat.asks.parallel` is unset. */
export const DEFAULT_ASK_PARALLEL = 4;

export function askParallelLimit(req: FrogBotRequest): number {
  return req.frogbot.config.ai?.chat?.asks?.parallel ?? DEFAULT_ASK_PARALLEL;
}

export function askDepthLimit(req: FrogBotRequest): number {
  return req.frogbot.config.ai?.chat?.asks?.depth ?? DEFAULT_ASK_DEPTH;
}

/** Walks `parentChat` up from `chatId`, stopping at a thread or one hop past the depth limit. */
export async function consultChain({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<ConsultChain> {
  const limit = askDepthLimit(req);
  const agents = new Set<string>();
  let agent: string | undefined;
  let depth = -1;
  let next: DocID | undefined = chatId;

  while (next !== undefined && depth <= limit) {
    const chat = (await req.frogbot.findByID({
      collection: messagesConfig(req).chatsSlug,
      id: next,
      depth: 0,
      disableErrors: true,
      overrideAccess: true,
      trash: true,
      req,
    })) as ChainChat | null;

    if (!chat) break;

    depth += 1;

    if (depth === 0) agent = chat.agent ?? undefined;

    if (chat.agent) agents.add(chat.agent);

    next = chat.kind === 'thread' ? undefined : parentID(chat.parentChat);
  }

  return { depth: Math.max(depth, 0), agents, ...(agent ? { agent } : {}) };
}

export function parentID(parent: ChainChat['parentChat']): DocID | undefined {
  if (parent === null || parent === undefined) return undefined;

  return typeof parent === 'object' ? parent.id : parent;
}

import { randomUUID } from 'node:crypto';

import type { DocID } from '../../collections/config/types.js';
import { compareAndSet } from '../../database/compareAndSet.js';
import type { FrogBotRequest } from '../../types/request.js';
import { CHAT_TURNS_SLUG } from '../collections/turns.js';
import type { ChatDocument } from '../findChat.js';
import { findLoggedTurn } from './events.js';
import { isJobTurn } from './hostTurn.js';
import type { TurnMessageDocument } from './messages.js';
import { findSentMessages, messagesConfig, updateMessageIfVersion } from './messages.js';
import { promoteQueuedMessage } from './queue.js';
import type { TurnDocument } from './state.js';
import { findTurn, isExpired, leaseUntil } from './state.js';
import { findUnreportedThreads } from './threadEnds.js';
import { writeThreadStatus } from './threadStatus.js';
import {
  DEFAULT_MAX_WAKES,
  holdsThreadResults,
  isThreadNotice,
  THREAD_NOTICE_NONCE,
  usesThreads,
} from './threadWakes.js';

type TakenTurn = {
  turn: TurnDocument;
  unstarted: boolean;
  data: Record<string, unknown>;
};

/**
 * Undoes a turn whose server went away before the turn's job was queued: queues the thread results it
 * had taken again, so the chat reads them in a turn that runs, and gives back the wake-up it counted,
 * also when it had taken no result yet.
 * It takes the row over first, so two servers never both do this: `undefined` when another one has.
 * A turn that runs in its request, or one that left something, is given back as it was.
 */
export async function takeBackNotices({
  req,
  turn,
}: {
  req: FrogBotRequest;
  turn: TurnDocument;
}): Promise<TakenTurn | undefined> {
  const asItWas = { turn, unstarted: false, data: {} };

  if (!usesThreads(req.frogbot.config) || !turn.attempt || turn.job || turn.compacting) {
    return asItWas;
  }

  if (!(await neverStarted({ req, turn }))) return asItWas;

  const notices = await findUnreadNotices({ req, turn });
  const woke = turn.wakeTurn === turn.attempt;

  if (notices.length === 0 && !woke) return asItWas;

  const attempt = randomUUID();

  const taken = await compareAndSet({
    req,
    collection: CHAT_TURNS_SLUG,
    where: {
      and: [
        { id: { equals: turn.id } },
        { state: { equals: 'running' } },
        { attempt: { equals: turn.attempt } },
        { job: { exists: false } },
        { leaseUntil: { less_than: new Date().toISOString() } },
      ],
    },
    data: { attempt, leaseUntil: leaseUntil(), ...(woke ? { wakeTurn: attempt } : {}) },
  });

  if (!taken) return undefined;

  for (const message of notices) {
    await updateMessageIfVersion({
      req,
      message,
      data: { status: 'queued', delivery: 'queue' },
    });
  }

  return {
    turn: { ...turn, attempt },
    unstarted: woke,
    data: woke ? { threadWakes: Math.max((turn.threadWakes ?? 0) - 1, 0), wakeTurn: null } : {},
  };
}

async function neverStarted({
  req,
  turn,
}: {
  req: FrogBotRequest;
  turn: TurnDocument;
}): Promise<boolean> {
  const chat = await findChat({ req, chatId: turn.id });
  const agent = chat?.agent ? req.frogbot.agents[chat.agent] : undefined;

  if (!chat || chat.channelKey || !agent || !isJobTurn({ agent, config: req.frogbot.config })) {
    return false;
  }

  return !(await findLoggedTurn({ req, chatId: turn.id, turnIds: [turn.attempt ?? undefined] }));
}

async function findUnreadNotices({
  req,
  turn,
}: {
  req: FrogBotRequest;
  turn: TurnDocument;
}): Promise<TurnMessageDocument[]> {
  const sent = await findSentMessages({ req, chatId: turn.id, overrideAccess: true });

  return sent
    .slice(sent.findLastIndex(({ role }) => role === 'assistant') + 1)
    .filter(isThreadNotice);
}

/**
 * Delivers the thread results a server that went away left behind: tells each parent of the ends its
 * threads still hold, then wakes every idle parent with results waiting that it may still read on its
 * own. Returns how many chats it moved on.
 */
export async function recoverThreadResults(req: FrogBotRequest): Promise<number> {
  if (!usesThreads(req.frogbot.config)) return 0;

  let recovered = 0;

  for (const { threadId, ends } of await findUnreportedThreads(req)) {
    const outcome = ends.at(-1)!.outcome;

    await writeThreadStatus({ req, chatId: threadId, state: 'idle', outcome });
    recovered += 1;
  }

  for (const chatId of await findWaitingParents(req)) {
    try {
      if (!(await mayWake({ req, chatId }))) continue;

      await promoteQueuedMessage({ req, chatId });
      recovered += 1;
    } catch (error) {
      req.frogbot.logger.error(
        { err: error, chatId },
        '[frogbot] Failed to deliver a thread result. It is tried again within a minute.',
      );
    }
  }

  return recovered;
}

async function findWaitingParents(req: FrogBotRequest): Promise<DocID[]> {
  const { docs } = await req.frogbot.find({
    collection: messagesConfig(req).messagesSlug,
    where: {
      and: [{ status: { equals: 'queued' } }, { clientNonce: { contains: THREAD_NOTICE_NONCE } }],
    },
    select: { chat: true, clientNonce: true, author: true },
    sort: ['createdAt', 'id'],
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  const chats = (docs as TurnMessageDocument[])
    .filter(isThreadNotice)
    .map(({ chat }) => (typeof chat === 'object' ? chat.id : chat));

  return [...new Set(chats)];
}

async function mayWake({ req, chatId }: { req: FrogBotRequest; chatId: DocID }): Promise<boolean> {
  const turn = await findTurn({ req, chatId });

  if (turn?.state === 'awaiting') return false;
  if (turn?.state === 'running' && !isExpired(turn.leaseUntil)) return false;

  const chat = await findChat({ req, chatId });
  const agent = chat?.agent ? req.frogbot.agents[chat.agent] : undefined;

  if (!agent) return false;

  return !holdsThreadResults({
    turn,
    maxWakes: agent.config.coordinator?.maxWakes ?? DEFAULT_MAX_WAKES,
  });
}

async function findChat({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<ChatDocument | null> {
  return req.frogbot.findByID({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  });
}

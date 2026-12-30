import { randomUUID } from 'node:crypto';

import type { DocID } from '../../collections/config/types.js';
import { compareAndSet } from '../../database/compareAndSet.js';
import type { Where } from '../../types/payload.js';
import type { FrogBotRequest } from '../../types/request.js';
import { CHAT_TURNS_SLUG } from '../collections/turns.js';
import { findTurnMessage, messagesConfig } from './messages.js';
import type { TurnOutcome } from './threadStatus.js';
import { usesThreads } from './threadWakes.js';

/** How one of a thread's turns ended, kept on its turn row until its parent has the message about it. */
export type ThreadEnd = { turnId: string; outcome: TurnOutcome; replyId?: string };

type EndsRow = { id: string; threadEnds?: ThreadEnd[] | null; threadEndsVersion?: string | null };

/**
 * Writes `data` to the turn row `where` matches. When that ends a thread's turn, the same write
 * records `end` and the reply it left, so the end can't be saved without the duty to report it: a
 * server that dies right after leaves it to the sweep.
 */
export async function endTurnRow({
  req,
  chatId,
  where,
  data,
  end,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  where: Where;
  data: Record<string, unknown>;
  end?: Pick<ThreadEnd, 'turnId' | 'outcome'>;
}): Promise<boolean> {
  if (!end || !usesThreads(req.frogbot.config) || !(await isThread({ req, chatId }))) {
    return compareAndSet({ req, collection: CHAT_TURNS_SLUG, where, data });
  }

  const reply = await findTurnMessage({ req, chatId });
  const recorded: ThreadEnd = { ...end, ...(reply ? { replyId: reply.id } : {}) };

  return changeEnds({ req, chatId, where, data, change: (ends) => [...ends, recorded] });
}

export async function findThreadEnds({
  req,
  threadId,
}: {
  req: FrogBotRequest;
  threadId: DocID;
}): Promise<ThreadEnd[]> {
  return (await findEndsRow({ req, chatId: threadId }))?.threadEnds ?? [];
}

/** Forgets the end of `turnId`, once the parent has its message or can't get one. */
export async function removeThreadEnd({
  req,
  threadId,
  turnId,
}: {
  req: FrogBotRequest;
  threadId: DocID;
  turnId: string;
}): Promise<void> {
  await changeEnds({
    req,
    chatId: threadId,
    where: { id: { equals: String(threadId) } },
    data: {},
    change: (ends) => ends.filter((end) => end.turnId !== turnId),
  });
}

/** The threads whose parent still has to be told how a turn ended, with those ends, oldest first. */
export async function findUnreportedThreads(
  req: FrogBotRequest,
): Promise<{ threadId: string; ends: ThreadEnd[] }[]> {
  const { docs } = await req.frogbot.find({
    collection: CHAT_TURNS_SLUG,
    where: { threadEndsVersion: { exists: true } },
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return (docs as EndsRow[]).flatMap(({ id, threadEnds }) =>
    threadEnds?.length ? [{ threadId: id, ends: threadEnds }] : [],
  );
}

async function changeEnds({
  req,
  chatId,
  where,
  data,
  change,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  where: Where;
  data: Record<string, unknown>;
  change: (ends: ThreadEnd[]) => ThreadEnd[];
}): Promise<boolean> {
  for (;;) {
    const row = await findEndsRow({ req, chatId });
    const version = row?.threadEndsVersion ?? null;
    const ends = change(row?.threadEnds ?? []);

    const changed = await compareAndSet({
      req,
      collection: CHAT_TURNS_SLUG,
      where: {
        and: [where, { threadEndsVersion: version ? { equals: version } : { exists: false } }],
      },
      data: {
        ...data,
        threadEnds: ends.length > 0 ? ends : null,
        threadEndsVersion: ends.length > 0 ? randomUUID() : null,
      },
    });

    if (changed) return true;

    if (((await findEndsRow({ req, chatId }))?.threadEndsVersion ?? null) === version) return false;
  }
}

async function findEndsRow({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<EndsRow | null> {
  return (await req.frogbot.findByID({
    collection: CHAT_TURNS_SLUG,
    id: String(chatId),
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as EndsRow | null;
}

async function isThread({ req, chatId }: { req: FrogBotRequest; chatId: DocID }): Promise<boolean> {
  const chat = (await req.frogbot.findByID({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    depth: 0,
    disableErrors: true,
    select: { kind: true },
    trash: true,
    req,
    overrideAccess: true,
  })) as { kind?: string | null } | null;

  return chat?.kind === 'thread';
}

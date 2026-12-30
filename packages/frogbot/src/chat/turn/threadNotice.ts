import { generateId } from 'ai';

import { finalText } from '../../agents/askAgent/run.js';
import type { ThreadChat } from '../../agents/threads/chats.js';
import { oneAtATime, threadRequest } from '../../agents/threads/chats.js';
import type { DocID } from '../../collections/config/types.js';
import { transactionEnded } from '../../jobs/transactions.js';
import type { FrogBotRequest } from '../../types/request.js';
import { relationID } from '../../utilities/relationID.js';
import { messagesToUIMessages } from '../messagesToUIMessages.js';
import { actorFromRequest } from './actor.js';
import { findTurnMessage, messagesConfig } from './messages.js';
import { promoteQueuedMessage } from './queue.js';
import type { TurnOutcome } from './threadStatus.js';
import { THREAD_NOTICE_NONCE } from './threadWakes.js';

const ENDED: Record<TurnOutcome, string> = {
  completed: 'is done',
  failed: 'failed before it finished',
  stopped: 'was stopped',
};

/**
 * Tells a thread's parent chat that the thread's turn `turnId` ended: one queued message, sent as
 * code, with the thread's id, how it ended and its final text. A repeat of the same end sends
 * nothing. The parent reads it in its next turn, or now when it is idle; `runQueuedTurn` decides
 * whether it may wake. A turn run inside its caller's transaction reports once that commits.
 */
export async function reportThreadEnd({
  req,
  threadId,
  turnId,
  outcome,
}: {
  req: FrogBotRequest;
  threadId: DocID;
  turnId: string;
  outcome: TurnOutcome;
}): Promise<void> {
  const report = () =>
    sendNotice({ req, threadId, turnId, outcome }).catch((error: unknown) => {
      req.frogbot.logger.error(
        { err: error, chatId: threadId },
        "[frogbot] Failed to tell a thread's parent chat how the thread ended.",
      );
    });

  if ((await req.transactionID) == null) {
    await report();

    return;
  }

  void transactionEnded(req).then((committed) => (committed ? report() : undefined));
}

async function sendNotice({
  req: turnReq,
  threadId,
  turnId,
  outcome,
}: {
  req: FrogBotRequest;
  threadId: DocID;
  turnId: string;
  outcome: TurnOutcome;
}): Promise<void> {
  const req = await turnReq.frogbot.createRequest({});
  const thread = await findLiveChat({ req, id: threadId });
  const parentId = relationID(thread?.parentChat);

  if (!thread || thread.kind !== 'thread' || parentId === null) return;

  const parent = await findLiveChat({ req, id: parentId });

  if (!parent) return;

  const clientNonce = `${THREAD_NOTICE_NONCE}${thread.id}:${turnId}:${outcome}`;

  const sent = await oneAtATime(`notice:${String(parentId)}`, async () => {
    if ((await findNotices({ req, parentId, clientNonce })).length > 0) return false;

    const ownerReq = await threadRequest({ req, chat: parent });

    if (!ownerReq) return false;

    const reply = await findTurnMessage({ req, chatId: thread.id });
    const answer = finalText(reply && messagesToUIMessages([reply])[0]);
    const id = generateId();
    const { messagesSlug } = messagesConfig(req);

    await req.frogbot.create({
      collection: messagesSlug,
      data: {
        id,
        chat: parentId,
        role: 'user',
        parts: [{ type: 'text', text: noticeText({ thread, outcome, answer }) }],
        author: actorFromRequest(ownerReq, { via: 'code' }),
        status: 'queued',
        delivery: 'queue',
        clientNonce,
      },
      req,
      overrideAccess: true,
    });

    const [first] = await findNotices({ req, parentId, clientNonce });

    if (first && first.id !== id) {
      await req.frogbot.delete({ collection: messagesSlug, id, req, overrideAccess: true });

      return false;
    }

    return true;
  });

  if (sent) await promoteQueuedMessage({ req, chatId: parentId });
}

function noticeText({
  thread,
  outcome,
  answer,
}: {
  thread: ThreadChat;
  outcome: TurnOutcome;
  answer: string;
}): string {
  const title = thread.title?.trim() ? `"${thread.title.trim()}" ` : '';

  return [
    `Thread ${title}(threadId ${String(thread.id)}) ${ENDED[outcome]}.`,
    ...(answer ? [`Its last reply:\n${answer}`] : []),
    'This message comes from the thread, not the person. Follow up with read_thread or message_thread.',
  ].join('\n\n');
}

async function findNotices({
  req,
  parentId,
  clientNonce,
}: {
  req: FrogBotRequest;
  parentId: DocID;
  clientNonce: string;
}): Promise<{ id: string }[]> {
  const { docs } = await req.frogbot.find({
    collection: messagesConfig(req).messagesSlug,
    where: { and: [{ chat: { equals: parentId } }, { clientNonce: { equals: clientNonce } }] },
    sort: ['createdAt', 'id'],
    limit: 10,
    depth: 0,
    select: { clientNonce: true },
    req,
    overrideAccess: true,
  });

  return docs as { id: string }[];
}

async function findLiveChat({
  req,
  id,
}: {
  req: FrogBotRequest;
  id: DocID;
}): Promise<ThreadChat | undefined> {
  const chat = (await req.frogbot.findByID({
    collection: messagesConfig(req).chatsSlug,
    id,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as ThreadChat | null;

  return chat ?? undefined;
}

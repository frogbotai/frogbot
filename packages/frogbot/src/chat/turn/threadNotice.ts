import { createHash } from 'node:crypto';

import type { ThreadChat } from '../../agents/threads/chats.js';
import type { DocID } from '../../collections/config/types.js';
import { transactionEnded } from '../../jobs/transactions.js';
import type { FrogBotRequest } from '../../types/request.js';
import { relationID } from '../../utilities/relationID.js';
import { chatOwnerId } from '../access/canWriteChat.js';
import { finalText } from '../finalText.js';
import { messagesToUIMessages } from '../messagesToUIMessages.js';
import { findMessage, messagesConfig } from './messages.js';
import { promoteQueuedMessage } from './queue.js';
import type { ThreadEnd } from './threadEnds.js';
import { findThreadEnds, removeThreadEnd } from './threadEnds.js';
import type { TurnOutcome } from './threadStatus.js';
import { THREAD_NOTICE_NONCE } from './threadWakes.js';

const ENDED: Record<TurnOutcome, string> = {
  completed: 'is done',
  failed: 'failed before it finished',
  stopped: 'was stopped',
};

/**
 * Tells a thread's parent chat how the thread's turns ended: for each end its turn row still holds,
 * one queued message, sent as code, with the thread's id, how it ended and the reply that turn left.
 * The end leaves the row once the message is saved, so an end whose server died first is told by the
 * sweep, and a repeat sends nothing. The parent reads it in its next turn, or now when it is idle;
 * `runQueuedTurn` decides whether it may wake. A turn run inside its caller's transaction reports
 * once that commits.
 */
export async function reportThreadEnds({
  req,
  threadId,
}: {
  req: FrogBotRequest;
  threadId: DocID;
}): Promise<void> {
  const report = () =>
    sendNotices({ req, threadId }).catch((error: unknown) => {
      req.frogbot.logger.error(
        { err: error, chatId: threadId },
        "[frogbot] Failed to tell a thread's parent chat how the thread ended. It is tried again within a minute.",
      );
    });

  if ((await req.transactionID) == null) {
    await report();

    return;
  }

  void transactionEnded(req).then((committed) => (committed ? report() : undefined));
}

async function sendNotices({
  req: turnReq,
  threadId,
}: {
  req: FrogBotRequest;
  threadId: DocID;
}): Promise<void> {
  const req = await turnReq.frogbot.createRequest({});
  const thread = await findLiveChat({ req, id: threadId });
  const parentId = relationID(thread?.parentChat);
  const parent =
    thread?.kind === 'thread' && parentId !== null
      ? await findLiveChat({ req, id: parentId })
      : undefined;

  let sent = false;

  for (const end of await findThreadEnds({ req, threadId })) {
    if (thread && parent && (await saveNotice({ req, thread, parent, end }))) sent = true;

    await removeThreadEnd({ req, threadId, turnId: end.turnId });
  }

  if (sent && parent) await promoteQueuedMessage({ req, chatId: parent.id });
}

async function saveNotice({
  req,
  thread,
  parent,
  end: { turnId, outcome, replyId },
}: {
  req: FrogBotRequest;
  thread: ThreadChat;
  parent: ThreadChat;
  end: ThreadEnd;
}): Promise<boolean> {
  const owner = chatOwnerId(parent);

  if (owner === null) return false;

  const clientNonce = `${THREAD_NOTICE_NONCE}${thread.id}:${turnId}:${outcome}`;
  const id = createHash('sha256').update(clientNonce).digest('base64url').slice(0, 22);
  const { messagesSlug } = messagesConfig(req);

  if (await noticeExists({ req, id })) return false;

  const reply = replyId ? await findMessage({ req, id: replyId }) : undefined;
  const answer = finalText(reply && messagesToUIMessages([reply])[0]);

  try {
    await req.frogbot.create({
      collection: messagesSlug,
      data: {
        id,
        chat: parent.id,
        role: 'user',
        parts: [{ type: 'text', text: noticeText({ thread, outcome, answer }) }],
        author: { user: { collection: req.frogbot.config.admin.user, id: owner }, via: 'code' },
        status: 'queued',
        delivery: 'queue',
        clientNonce,
      },
      req,
      overrideAccess: true,
    });
  } catch (error) {
    if (await noticeExists({ req, id })) return false;

    throw error;
  }

  return true;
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

async function noticeExists({ req, id }: { req: FrogBotRequest; id: string }): Promise<boolean> {
  const { totalDocs } = await req.frogbot.count({
    collection: messagesConfig(req).messagesSlug,
    where: { id: { equals: id } },
    trash: true,
    req,
    overrideAccess: true,
  });

  return totalDocs > 0;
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

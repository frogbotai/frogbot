import { createHash } from 'node:crypto';

import type { DocID } from '../collections/config/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { findSentMessage, type TurnStart } from './chatContext.js';
import { actorFromRequest } from './turn/actor.js';
import type { TurnMessageDocument } from './turn/messages.js';

const LOCK_TTL = 30_000;
const LOCK_WAIT = 15_000;

/**
 * Starts a send with `start` once per `clientNonce`, or returns the message an earlier try of it
 * saved. Tries that arrive together take turns, so the second finds the first one's message even
 * when the send creates its chat.
 */
export async function sendOnce({
  req,
  agentSlug,
  chatId,
  clientNonce,
  start,
}: {
  req: FrogBotRequest;
  agentSlug: string;
  chatId?: DocID;
  clientNonce: string;
  start: () => Promise<TurnStart>;
}): Promise<{ sent: TurnMessageDocument } | { started: TurnStart }> {
  const { user } = actorFromRequest(req);
  const send = JSON.stringify([agentSlug, user, clientNonce]);
  const key = `chat-send:${createHash('sha256').update(send).digest('hex')}`;
  let result: { sent: TurnMessageDocument } | { started: TurnStart } | undefined;

  try {
    await req.frogbot.kv.lock(
      key,
      LOCK_TTL,
      async () => {
        const sent = await findSentMessage({ req, agentSlug, chatId, clientNonce });

        result = sent ? { sent } : { started: await start() };
      },
      { wait: LOCK_WAIT },
    );
  } catch (error) {
    if (!result) throw error;

    req.frogbot.logger.error({ err: error }, '[frogbot] Failed to release a chat send lock.');
  }

  return result!;
}

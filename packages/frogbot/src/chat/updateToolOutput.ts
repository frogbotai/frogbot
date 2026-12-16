import type { DocID } from '../collections/config/types.js';
import type { FrogBotRequest } from '../types/request.js';
import {
  isToolPart,
  messagesConfig,
  OUTPUT_UPDATED,
  type TurnMessageDocument,
  updateMessageIfVersion,
} from './turn/messages.js';

export type UpdateToolOutputProps = {
  req: FrogBotRequest;
  chatId: DocID;
  /** The call's ID, `ctx.agent.toolCallId` when the tool ran. */
  toolCallId: string;
  /** The result that replaces the stored one. The model reads it on the chat's next turn. */
  output: unknown;
};

const PAGE = 20;

async function findCall({
  req,
  chatId,
  toolCallId,
}: Omit<UpdateToolOutputProps, 'output'>): Promise<TurnMessageDocument | undefined> {
  const chat = messagesConfig(req);

  for (let page = 1; ; page++) {
    const found = await req.frogbot.find({
      collection: chat.messagesSlug,
      where: { and: [{ chat: { equals: chatId } }, { role: { equals: 'assistant' } }] },
      sort: ['-createdAt', '-id'],
      limit: PAGE,
      page,
      depth: 0,
      req,
      overrideAccess: true,
    });

    const docs = found.docs as TurnMessageDocument[];
    const match = docs.find((message) =>
      message.parts.some((part) => isToolPart(part) && part.toolCallId === toolCallId),
    );

    if (match || !found.hasNextPage) return match;
  }
}

/**
 * Replaces the stored result of a finished tool call, for a tool whose work ends after its call
 * does, such as a background job. Only a call in state `output-available` changes, and a later
 * save of the turn that made the call keeps the new output. Returns
 * whether it did: `false` when the call is gone, never finished, or changed during both writes.
 */
export async function updateToolOutput({
  req,
  chatId,
  toolCallId,
  output,
}: UpdateToolOutputProps): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const message = await findCall({ req, chatId, toolCallId });
    if (!message) return false;

    const part = message.parts.find(
      (candidate) => isToolPart(candidate) && candidate.toolCallId === toolCallId,
    );

    if (!part || !isToolPart(part) || part.state !== 'output-available') return false;

    const written = await updateMessageIfVersion({
      req,
      message,
      data: {
        parts: message.parts.map((candidate) =>
          candidate === part
            ? { ...part, output, toolMetadata: { ...part.toolMetadata, [OUTPUT_UPDATED]: true } }
            : candidate,
        ),
      },
    });

    if (written) return true;
  }

  return false;
}

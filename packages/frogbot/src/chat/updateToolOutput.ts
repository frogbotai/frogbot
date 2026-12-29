import { getToolName } from 'ai';

import type { DocID } from '../collections/config/types.js';
import type { FrogBotRequest } from '../types/request.js';
import {
  isToolPart,
  messagesConfig,
  OUTPUT_UPDATED,
  type ToolPart,
  type TurnMessageDocument,
  updateMessageIfVersion,
} from './turn/messages.js';

export type UpdateToolOutputProps = {
  req: FrogBotRequest;
  chatId: DocID;
  /** The call's ID, `ctx.agent.toolCallId` when the tool ran. */
  toolCallId: string;
  /** The tool's slug. A call with the same ID from another tool is left alone, since some providers reuse IDs such as `call_0`. */
  toolName: string;
  /** Picks the call by its current output when the chat has several of this tool's calls with this ID. */
  matches?: (output: unknown) => boolean;
  /** The result that replaces the stored one. The model reads it on the chat's next turn. */
  output: unknown;
};

const PAGE = 20;

type Find = Omit<UpdateToolOutputProps, 'output'>;

function isCall(
  part: TurnMessageDocument['parts'][number],
  { toolCallId, toolName, matches }: Find,
): part is ToolPart {
  return (
    isToolPart(part) &&
    part.toolCallId === toolCallId &&
    getToolName(part) === toolName &&
    (!matches || matches(part.output))
  );
}

async function findCall(
  find: Find,
): Promise<{ message: TurnMessageDocument; part: ToolPart } | undefined> {
  const { req, chatId } = find;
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

    for (const message of found.docs as TurnMessageDocument[]) {
      const part = message.parts.find((candidate) => isCall(candidate, find));

      if (part) return { message, part };
    }

    if (!found.hasNextPage) return undefined;
  }
}

/**
 * Replaces the stored result of a finished tool call, for a tool whose work ends after its call
 * does, such as a background job. Only the newest call of `toolName` with that ID, in state
 * `output-available`, changes, and a later save of the turn that made the call keeps the new
 * output. Returns whether it did: `false` when the call is gone or not saved yet, never finished,
 * or changed during both writes.
 */
export async function updateToolOutput({
  output,
  ...find
}: UpdateToolOutputProps): Promise<boolean> {
  const { req } = find;

  for (let attempt = 0; attempt < 2; attempt++) {
    const call = await findCall(find);

    if (call?.part.state !== 'output-available') return false;

    const { message, part } = call;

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

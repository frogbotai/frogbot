import type { Message as ChatMessage, Thread } from 'chat';

import type { FrogBotRequest } from '../../../types/request.js';
import type { QuestionInteraction, QuestionMessage } from '../types.js';
import type { CommentHost } from './commentQuestions.js';

/** Posts, edits and reads a question's comments on one host. */
export function commentThread({ slug, rawComment }: Pick<CommentHost, 'slug' | 'rawComment'>) {
  function postedAt(raw: unknown): string {
    const created = rawComment(raw)?.created_at;
    const at = typeof created === 'string' ? Date.parse(created) : Number.NaN;

    return Number.isFinite(at) ? new Date(at).toISOString() : '';
  }

  return {
    async postComments({
      bodies,
      q,
      thread,
    }: {
      bodies: string[];
      q: number;
      thread: Thread;
    }): Promise<QuestionMessage[]> {
      const messages: QuestionMessage[] = [];

      try {
        for (const body of bodies) {
          const sent = await thread.adapter.postMessage(thread.id, { raw: body });

          messages.push({ id: sent.id, postedAt: postedAt(sent.raw), question: q });
        }
      } catch (error) {
        await Promise.allSettled(
          messages.map(({ id }) => thread.adapter.deleteMessage(thread.id, id)),
        );

        throw error;
      }

      return messages;
    },

    async editComments({
      edits,
      req,
      thread,
      toolCallId,
    }: {
      edits: Array<{ body: string; id: string }>;
      req: FrogBotRequest;
      thread: Thread;
      toolCallId: string;
    }): Promise<void> {
      const results = await Promise.allSettled(
        edits.map(({ body, id }) => thread.adapter.editMessage(thread.id, id, { raw: body })),
      );

      results.forEach((result, index) => {
        if (result.status === 'fulfilled') return;

        req.frogbot.logger.error(
          { err: result.reason, piece: slug, toolCallId, commentId: edits[index].id },
          `[piece-${slug}] Could not close a question comment.`,
        );
      });
    },

    async postNotice({
      interaction,
      text,
      thread,
    }: {
      interaction: QuestionInteraction;
      text: string;
      thread: Thread;
    }): Promise<void> {
      const login = interaction.type === 'message' ? commenter(interaction.message) : '';

      await thread.adapter.postMessage(thread.id, {
        raw: login ? `\`@${login}\` ${text}` : text,
      });
    },

    commentBody(message: ChatMessage): string {
      const body = rawComment(message.raw)?.body;

      return typeof body === 'string' ? body : message.text;
    },
  };
}

export function commenter(message: ChatMessage): string {
  return message.author.userName || message.author.userId;
}

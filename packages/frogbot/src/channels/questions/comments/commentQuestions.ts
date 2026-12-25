import type { PieceChannelQuestions, QuestionParseResult } from '../types.js';
import { readAnswer, readCommand } from './commentCommands.js';
import {
  type CommentQuestionState,
  commentsFor,
  predatesQuestion,
  readState,
} from './commentState.js';
import { commentText } from './commentText.js';
import { commenter, commentThread } from './commentThread.js';

/** What differs between hosts whose questions are answered in comments, such as GitHub and GitLab. */
export type CommentHost = {
  /** The piece instance's slug. */
  slug: string;
  /** The most characters one comment holds. */
  commentLimit: number;
  /** The line above the commands, such as `Reply in a new comment:`. */
  replyHint: string;
  /** Breaks up references the host would link, such as `#12`. */
  escapeReferences: (text: string) => string;
  /** The comment inside a webhook or API payload. */
  rawComment: (raw: unknown) => { body?: unknown; created_at?: unknown } | undefined;
};

const ignore: QuestionParseResult = { kind: 'ignore' };

/** Channel questions a person answers by commenting `/answer 2` or `/dismiss`. */
export function commentQuestions(host: CommentHost): PieceChannelQuestions {
  const { answeredComment, closedPageComment, escapeInline, instructions, questionPages } =
    commentText(host);

  const { commentBody, editComments, postComments, postNotice } = commentThread(host);

  return {
    async render({ calls, thread }) {
      const [call] = calls;

      if (!call) return [];

      const messages = await postComments({ bodies: questionPages({ call, q: 0 }), q: 0, thread });

      return [
        {
          calls: [call.toolCallId],
          messages,
          state: { q: 0, answers: [], by: [] } satisfies CommentQuestionState,
        },
      ];
    },

    parse({ call, interaction, question, settled }) {
      if (interaction.type !== 'message') return ignore;

      const { message } = interaction;

      if (message.author.isBot || message.author.isMe) return ignore;

      const command = readCommand(commentBody(message));

      if (command.kind === 'none') return ignore;

      if (settled || predatesQuestion({ commentId: message.id, question })) {
        return { kind: 'stale' };
      }

      const state = readState(question.state);
      const item = call.input.questions[state.q];

      if (!item) return ignore;

      if (command.kind === 'dismiss') {
        return command.rest
          ? { kind: 'rejected', reason: 'Reply /dismiss on its own to decline.' }
          : { kind: 'dismiss' };
      }

      const answer = readAnswer({ item, text: command.rest });

      if ('reason' in answer) return { kind: 'rejected', reason: answer.reason };

      const answers = [...state.answers.slice(0, state.q), { header: item.header, ...answer }];

      if (answers.length === call.input.questions.length) {
        return { kind: 'answer', output: { answers } };
      }

      return {
        kind: 'partial',
        state: {
          q: state.q + 1,
          answers,
          by: [...state.by.slice(0, state.q), commenter(message)],
        } satisfies CommentQuestionState,
      };
    },

    async updated({ call, question, req, thread }) {
      const { answers, by, q } = readState(question.state);
      const posted = await postComments({ bodies: questionPages({ call, q }), q, thread });
      const answered = q - 1;

      await editComments({
        edits: commentsFor({ question, q: answered }).map(({ id }, page) => ({
          id,
          body:
            page === 0
              ? answeredComment({ answer: answers[answered], by: by[answered], call, q: answered })
              : closedPageComment({ call, q: answered }),
        })),
        req,
        thread,
        toolCallId: call.toolCallId,
      });

      return { messages: [...question.messages, ...posted] };
    },

    async settled({ actor, call, outcome, question, req, thread }) {
      const state = readState(question.state);
      const output = 'output' in outcome ? outcome.output : undefined;
      const login =
        actor?.channel?.piece === host.slug ? actor.channel.username || actor.channel.id : '';

      const bodyFor = (q: number) => {
        const current = q === state.q;
        const answer = output?.answers[q] ?? (current ? undefined : state.answers[q]);
        const by = current ? login : state.by[q];

        return answeredComment({ answer, by: by || undefined, call, q });
      };

      const seen = new Set<number>();

      const edits = question.messages.map(({ id, question: q = 0 }) => {
        const first = !seen.has(q);

        seen.add(q);

        return { id, body: first ? bodyFor(q) : closedPageComment({ call, q }) };
      });

      await editComments({ edits, req, thread, toolCallId: call.toolCallId });

      const closed = { dismissed: !output, ...(login ? { by: login } : {}) };

      return { state: { ...state, closed } satisfies CommentQuestionState };
    },

    rejected({ call, interaction, question, reason, thread }) {
      const { questions } = call.input;
      const { q } = readState(question.state);
      const item = questions[q];
      const shown = item && commentsFor({ question, q }).length > 0;

      const help = shown
        ? `\n\n${instructions({ item, total: questions.length })}`
        : ' Nothing was recorded, so read the next question before you answer again.';

      return postNotice({ interaction, text: `${escapeInline(reason)}${help}`, thread });
    },

    denied({ interaction, thread }) {
      return postNotice({
        interaction,
        text: "doesn't have access to answer this question.",
        thread,
      });
    },

    stale({ call, interaction, question, thread }) {
      const state = readState(question.state);
      const earlier =
        interaction.type === 'message' &&
        !state.closed &&
        predatesQuestion({ commentId: interaction.message.id, question });

      const total = call.input.questions.length;

      return postNotice({ interaction, text: staleText({ earlier, state, total }), thread });
    },
  };
}

function staleText({
  earlier,
  state,
  total,
}: {
  earlier: boolean;
  state: CommentQuestionState;
  total: number;
}): string {
  if (earlier && state.q === 0) {
    return 'That reply was sent before this question was posted. Reply again to answer it.';
  }

  if (earlier) {
    return `That reply was for an earlier question. Answer question ${state.q + 1} of ${total} instead.`;
  }

  if (!state.closed) return 'This question is no longer open.';

  const by = state.closed.by ? ` by \`@${state.closed.by}\`` : '';

  return `This question was already ${state.closed.dismissed ? 'dismissed' : 'answered'}${by}.`;
}

import type { PieceChannelQuestions } from 'frogbot/pieces';

import type { GitlabClient } from '../client.js';
import { questionPages } from './comments.js';
import type { GitlabQuestionState } from './state.js';
import { postComments } from './thread.js';

export const renderGitlabQuestion: PieceChannelQuestions<GitlabClient>['render'] = async ({
  calls,
  thread,
}) => {
  const [call] = calls;

  if (!call) return [];

  const messages = await postComments({ bodies: questionPages({ call, q: 0 }), q: 0, thread });

  return [
    {
      calls: [call.toolCallId],
      messages,
      state: { q: 0, answers: [], by: [] } satisfies GitlabQuestionState,
    },
  ];
};

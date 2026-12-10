import type { PieceChannelQuestions } from 'frogbot/pieces';

import type { GitlabClient } from '../client.js';
import { denyGitlabQuestion, rejectGitlabQuestion, staleGitlabQuestion } from './notify.js';
import { parseGitlabQuestion } from './parse.js';
import { renderGitlabQuestion } from './render.js';
import { settleGitlabQuestion } from './settled.js';
import { updateGitlabQuestion } from './updated.js';

/** The `/answer` and `/dismiss` question flow for the GitLab channel with this piece slug. */
export const gitlabQuestions = (slug: string): PieceChannelQuestions<GitlabClient> => ({
  render: renderGitlabQuestion,
  parse: parseGitlabQuestion,
  settled: settleGitlabQuestion(slug),
  updated: updateGitlabQuestion,
  rejected: rejectGitlabQuestion,
  denied: denyGitlabQuestion,
  stale: staleGitlabQuestion,
});

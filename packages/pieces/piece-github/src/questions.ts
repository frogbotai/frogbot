import { commentQuestions } from 'frogbot/pieces';

type RawComment = { comment?: { body?: unknown; created_at?: unknown } };

export const githubQuestions = commentQuestions({
  slug: 'github',
  commentLimit: 65_536,
  replyHint: 'Reply in a new comment:',
  escapeReferences: (text) =>
    text.replace(/#(?=\d)/g, '#\u200b').replace(/\b(gh)-(?=\d)/gi, '$1-\u200b'),
  rawComment: (raw) => (raw as RawComment | undefined)?.comment,
});

import { commentQuestions } from 'frogbot/pieces';

type RawNote = { note?: { body?: unknown; created_at?: unknown } };

/** The `/answer` and `/dismiss` question flow for the GitLab channel with this piece slug. */
export const gitlabQuestions = (slug: string) =>
  commentQuestions({
    slug,
    commentLimit: 1_000_000,
    replyHint: 'Reply in this thread:',
    escapeReferences: (text) => text.replace(/([#!$%])(?=\w)/g, '$1\u200b'),
    rawComment: (raw) => (raw as RawNote | undefined)?.note,
  });

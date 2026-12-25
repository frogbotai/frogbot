import { z } from 'zod';

import { defineAction } from '../define.js';
import { discussionId, noteableFields, noteableLine, noteablePath } from '../fields.js';
import { discussion } from '../resources.js';

export const getDiscussion = defineAction({
  slug: 'getDiscussion',
  label: { en: 'Get discussion' },
  summary: ({ calls }) =>
    calls.length === 1
      ? noteableLine(
          calls[0].input,
          (ref) => `read a GitLab discussion on ${ref}`,
          'read a GitLab discussion',
        )
      : `read ${calls.length} GitLab discussions`,
  description: 'Get one discussion thread on a merge request or issue, with all its notes.',
  input: z.object({ ...noteableFields, discussionId }),
  output: discussion,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(`${noteablePath(input)}/discussions/${input.discussionId}`, discussion, {
      signal,
    }),
});

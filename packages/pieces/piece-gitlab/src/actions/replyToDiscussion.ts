import { z } from 'zod';

import { defineAction } from '../define.js';
import { discussionId, noteableFields, noteableLine, noteablePath } from '../fields.js';
import { note } from '../resources.js';

export const replyToDiscussion = defineAction({
  slug: 'replyToDiscussion',
  label: { en: 'Reply to discussion' },
  summary: ({ calls }) =>
    calls.length === 1
      ? noteableLine(
          calls[0].input,
          (ref) => `replied in a GitLab discussion on ${ref}`,
          'replied in a GitLab discussion',
        )
      : `posted ${calls.length} GitLab discussion replies`,
  description: 'Add a note to an existing discussion thread on a merge request or issue.',
  input: z.object({ ...noteableFields, discussionId, body: z.string().min(1) }),
  output: note,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(`${noteablePath(input)}/discussions/${input.discussionId}/notes`, note, {
      method: 'POST',
      body: { body: input.body },
      signal,
    }),
});

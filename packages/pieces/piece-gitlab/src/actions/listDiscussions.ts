import { z } from 'zod';

import { defineAction } from '../define.js';
import {
  noteableFields,
  noteableLine,
  noteablePath,
  pageFields,
  pageOutput,
  pageQuery,
} from '../fields.js';
import { discussion } from '../resources.js';

const output = pageOutput(discussion);

export const listDiscussions = defineAction({
  slug: 'listDiscussions',
  label: { en: 'List discussions' },
  summary: ({ calls }) =>
    calls.length === 1
      ? noteableLine(
          calls[0].input,
          (ref) => `read the GitLab discussions on ${ref}`,
          'read GitLab discussions',
        )
      : `read GitLab discussions ${calls.length} times`,
  description:
    'List the discussion threads on a merge request or issue, each with its notes. Line comments carry a position.',
  input: z.object(noteableFields).extend(pageFields),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.page(`${noteablePath(input)}/discussions`, discussion, {
      query: pageQuery(input),
      signal,
    }),
});

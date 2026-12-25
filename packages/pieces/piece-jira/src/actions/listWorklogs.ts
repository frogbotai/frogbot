import { z } from 'zod';

import { aboutIssue, issueKey } from '../config.js';
import { defineAction } from '../define.js';
import { listOutput, offsetPage, pageInput } from '../pagination.js';
import { issuePath, user } from '../records.js';
import { issueOptions } from './options.js';

const item = z
  .object({
    id: z.string(),
    author: user.optional(),
    comment: z.unknown().optional(),
    started: z.string().optional(),
    timeSpentSeconds: z.number().optional(),
  })
  .passthrough();

export const listWorklogs = defineAction({
  slug: 'listWorklogs',
  label: { en: 'List worklogs' },
  summary: ({ calls }) =>
    calls.length === 1
      ? aboutIssue(calls[0].input.issueKey, 'listed worklogs for')
      : `listed Jira worklogs ${calls.length} times`,
  description: "List one page of an issue's worklogs.",
  input: z.object({ issueKey, ...pageInput }),
  output: listOutput(item),
  idempotent: true,
  options: { issueKey: issueOptions },
  async run({ client, input, signal }) {
    return offsetPage(client, item, {
      path: issuePath(input.issueKey, '/worklog'),
      key: 'worklogs',
      limit: input.limit,
      cursor: input.cursor,
      signal,
    });
  },
});

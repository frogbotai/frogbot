import { times } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { listOutput, offsetPage, pageInput } from '../pagination.js';

const item = z
  .object({ id: z.string(), name: z.string(), description: z.string().optional() })
  .passthrough();

export const listPriorities = defineAction({
  slug: 'listPriorities',
  label: { en: 'List priorities' },
  summary: times('listed Jira priorities'),
  description: 'List one page of issue priorities.',
  input: z.object({ ...pageInput }),
  output: listOutput(item),
  idempotent: true,

  async run({ client, input, signal }) {
    return offsetPage(client, item, {
      path: '/priority/search',
      key: 'values',
      limit: input.limit,
      cursor: input.cursor,
      signal,
    });
  },
});

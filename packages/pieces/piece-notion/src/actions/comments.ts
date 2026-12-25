import { z } from 'zod';

import { notionId } from '../config.js';
import { defineAction } from '../define.js';
import { notionComment } from '../schemas.js';

export const addComment = defineAction({
  slug: 'addComment',
  label: { en: 'Add comment' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'commented on a Notion page' : `commented on ${calls.length} Notion pages`,
  description: 'Add a comment to a page.',
  input: z.object({ pageId: notionId, commentText: z.string().min(1) }),
  output: notionComment,
  idempotent: false,
  async run({ client, input, signal }) {
    const result = await client.request({
      method: 'POST',
      path: '/comments',
      body: {
        parent: { page_id: input.pageId },
        rich_text: [{ text: { content: input.commentText } }],
      },
      signal,
    });

    return notionComment.parse(result);
  },
});

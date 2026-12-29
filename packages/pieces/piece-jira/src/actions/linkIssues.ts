import { z } from 'zod';

import { identifier, issueKey, readableKey } from '../config.js';
import { defineAction } from '../define.js';
import { issueRef, success } from '../records.js';
import { issueOptions, linkTypeOptions } from './options.js';

export const linkIssues = defineAction({
  slug: 'linkIssues',
  label: { en: 'Link issues' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `linked ${calls.length} pairs of Jira issues`;

    const first = readableKey(calls[0].input.firstIssueKey);
    const second = readableKey(calls[0].input.secondIssueKey);

    return first && second ? `linked Jira issues ${first} and ${second}` : 'linked two Jira issues';
  },
  description:
    'Link two Jira issues with a link type such as Blocks. The first issue takes the outward role: it blocks the second.',
  input: z.object({
    firstIssueKey: issueKey,
    linkTypeId: identifier.meta({ label: 'Link type' }),
    secondIssueKey: issueKey,
  }),
  output: success,
  idempotent: false,
  options: {
    firstIssueKey: issueOptions,
    linkTypeId: linkTypeOptions,
    secondIssueKey: issueOptions,
  },
  async run({ client, input, signal }) {
    await client.request(z.unknown(), {
      method: 'POST',
      path: '/issueLink',
      body: {
        type: { id: input.linkTypeId },
        outwardIssue: issueRef(input.firstIssueKey),
        inwardIssue: issueRef(input.secondIssueKey),
      },
      signal,
    });

    return { success: true as const };
  },
});

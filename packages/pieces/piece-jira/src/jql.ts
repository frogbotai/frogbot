import { z } from 'zod';

import type { JiraClient } from './client.js';

const sanitized = z.object({
  queries: z.array(z.object({ sanitizedQuery: z.string().nullish() })),
});

/** The query as Jira's sanitizer rewrites it, or unchanged when Jira can't. */
export async function sanitizeJql(
  client: JiraClient,
  jql: string,
  signal?: AbortSignal,
): Promise<string> {
  const result = await client.request(sanitized, {
    method: 'POST',
    path: '/jql/sanitize',
    body: { queries: [{ query: jql }] },
    signal,
  });

  return result.queries[0]?.sanitizedQuery ?? jql;
}

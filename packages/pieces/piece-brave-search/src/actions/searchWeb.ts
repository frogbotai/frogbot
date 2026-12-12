import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';

const input = z.object({
  query: z.string().min(1).meta({ label: 'Query', description: 'The search query' }),
  count: z.number().int().min(1).max(20).default(10).meta({
    label: 'Count',
    description: 'Number of results (1-20)',
  }),
});

const result = z
  .object({
    title: z.string(),
    url: z.string(),
    description: z.string().optional(),
    meta_url: z.object({ favicon: z.string().nullish() }).passthrough().optional(),
    profile: z.object({ img: z.string().nullish() }).passthrough().optional(),
  })
  .passthrough();

const output = z
  .object({
    type: z.string().optional(),
    query: z.object({ original: z.string() }).passthrough().optional(),
    web: z
      .object({ results: z.array(result) })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const searchWeb = defineAction({
  slug: 'searchWeb',
  label: { en: 'Search the web' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(calls[0].input.query, (query) => `searched the web for ${query}`, 'searched the web')
      : `searched the web ${calls.length} times`,
  description: 'Search the public web with Brave Search.',
  input,
  output,
  idempotent: true,
  component: '@frogbotai/ui/chat#WebSearchToolRender',
  async run({ client, input: values, req }) {
    const response = await client.request({
      path: '/web/search',
      query: { q: values.query, count: values.count },
      signal: req.signal ?? undefined,
    });

    return response.body as z.output<typeof output>;
  },
});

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

const result = z.looseObject({
  title: z.string(),
  url: z.string(),
  description: z.string().optional(),
  meta_url: z.looseObject({ favicon: z.string().nullish() }).optional(),
  profile: z.looseObject({ img: z.string().nullish() }).optional(),
});

const output = z.looseObject({
  type: z.string().optional(),
  query: z.looseObject({ original: z.string() }).optional(),
  web: z.looseObject({ results: z.array(result) }).optional(),
});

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
  async run({ client, input: values, signal }) {
    const response = await client.request({
      path: '/web/search',
      query: { q: values.query, count: values.count },
      signal,
    });

    return response.body as z.output<typeof output>;
  },
});

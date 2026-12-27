import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { metadata } from '../schemas.js';

const listInput = z.object({
  path: z.string(),
  recursive: z.boolean().default(false),
  limit: z.number().int().min(1).max(2000).default(2000),
});

const listPage = z.object({
  entries: z.array(metadata),
  cursor: z.string().min(1),
  has_more: z.boolean(),
});

const listOutput = z.object({
  entries: z.array(metadata),
  cursor: z.string().min(1),
});

export const listFolder = defineAction({
  slug: 'listFolder',
  label: { en: 'List folder' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.path,
          (path) => `listed Dropbox folder ${path}`,
          'listed the root Dropbox folder',
        )
      : `listed ${calls.length} Dropbox folders`,
  description: 'List all contents of a Dropbox folder, following pagination.',
  input: listInput,
  output: listOutput,
  idempotent: true,
  async run({ client, input: { path, recursive, limit }, signal }) {
    let page = await client.rpc('files/list_folder', { path, recursive, limit }, listPage, signal);
    const entries = [...page.entries];

    while (page.has_more) {
      page = await client.rpc(
        'files/list_folder/continue',
        { cursor: page.cursor },
        listPage,
        signal,
      );

      entries.push(...page.entries);
    }

    return { entries, cursor: page.cursor };
  },
});

const searchInput = z.object({
  query: z.string().min(3),
  path: z.string().default(''),
  maxResults: z.number().int().min(1).max(1000).default(100),
  orderBy: z.enum(['relevance', 'modified_time']).default('relevance'),
  fileStatus: z.enum(['active', 'deleted']).default('active'),
  filenameOnly: z.boolean().default(false),
  fileExtensions: z.string().optional(),
  fileCategories: z.string().optional(),
  accountId: z.string().optional(),
});

const searchMatch = z
  .object({
    metadata: z.discriminatedUnion('.tag', [
      z.object({ '.tag': z.literal('metadata'), metadata }),
      z.object({ '.tag': z.literal('text_content'), metadata }),
    ]),
  })
  .catchall(z.json());

const searchOutput = z
  .object({
    matches: z.array(searchMatch),
    has_more: z.boolean(),
    cursor: z.string().optional(),
  })
  .catchall(z.json());

export const searchFiles = defineAction({
  slug: 'searchFiles',
  label: { en: 'Search files' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(calls[0].input.query, (query) => `searched Dropbox for ${query}`, 'searched Dropbox')
      : `searched Dropbox ${calls.length} times`,
  description: 'Search Dropbox files and folders.',
  input: searchInput,
  output: searchOutput,
  idempotent: true,
  async run({ client, input, signal }) {
    return client.rpc(
      'files/search_v2',
      {
        query: input.query,
        options: {
          path: input.path,
          max_results: input.maxResults,
          order_by: input.orderBy,
          file_status: input.fileStatus,
          filename_only: input.filenameOnly,
          file_extensions: input.fileExtensions?.split(','),
          file_categories: input.fileCategories?.split(','),
          account_id: input.accountId,
        },
      },
      searchOutput,
      signal,
    );
  },
});

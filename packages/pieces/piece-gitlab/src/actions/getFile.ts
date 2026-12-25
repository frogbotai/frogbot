import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { filePath, project, projectPath } from '../fields.js';

const file = z.looseObject({
  file_name: z.string(),
  file_path: z.string(),
  size: z.number().int(),
  encoding: z.string(),
  content: z.string(),
  ref: z.string(),
  blob_id: z.string(),
  commit_id: z.string(),
  last_commit_id: z.string(),
});

export const getFile = defineAction({
  slug: 'getFile',
  label: { en: 'Get file' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(calls[0].input.filePath, (path) => `read GitLab file ${path}`, 'read a GitLab file')
      : `read ${calls.length} GitLab files`,
  description:
    'Read a text file at a branch, tag or commit, with its blob and last commit IDs. Use getRawFile for only the content.',
  input: z.object({
    project,
    filePath,
    ref: z.string().min(1).meta({ description: 'Branch, tag or commit SHA.' }),
  }),
  output: file,
  idempotent: true,
  async run({ client, input, signal }) {
    const value = await client.request(
      `${projectPath(input.project)}/repository/files/${encodeURIComponent(input.filePath)}`,
      file,
      { query: { ref: input.ref }, signal },
    );

    return value.encoding === 'base64'
      ? {
          ...value,
          encoding: 'text',
          content: Buffer.from(value.content, 'base64').toString('utf8'),
        }
      : value;
  },
});

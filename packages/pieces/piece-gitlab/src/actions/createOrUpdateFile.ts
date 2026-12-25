import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { GitlabError } from '../client.js';
import { defineAction } from '../define.js';
import { filePath, project, projectPath } from '../fields.js';

export const createOrUpdateFile = defineAction({
  slug: 'createOrUpdateFile',
  label: { en: 'Create or update file' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.filePath,
          (path) => `committed GitLab file ${path}`,
          'committed a GitLab file',
        )
      : `committed ${calls.length} GitLab files`,
  description:
    'Commit one file to a branch, creating it or replacing its content. Use createCommit to change several files at once. Set startBranch to create the branch from it.',
  input: z.object({
    project,
    filePath,
    branch: z.string().min(1),
    content: z.string(),
    commitMessage: z.string().min(1),
    startBranch: z.string().min(1).optional(),
    encoding: z.enum(['text', 'base64']).optional(),
  }),
  output: z.object({ file_path: z.string(), branch: z.string(), created: z.boolean() }),
  idempotent: false,
  async run({ client, input, signal }) {
    const path = `${projectPath(input.project)}/repository/files/${encodeURIComponent(input.filePath)}`;
    const ref = input.startBranch ?? input.branch;
    const created = await client.request(path, z.unknown(), { query: { ref }, signal }).then(
      () => false,
      (error: unknown) => {
        if (error instanceof GitlabError && error.status === 404) return true;

        throw error;
      },
    );

    const value = await client.request(
      path,
      z.looseObject({ file_path: z.string(), branch: z.string() }),
      {
        method: created ? 'POST' : 'PUT',
        body: {
          branch: input.branch,
          start_branch: input.startBranch,
          content: input.content,
          commit_message: input.commitMessage,
          encoding: input.encoding,
        },
        signal,
      },
    );

    return { file_path: value.file_path, branch: value.branch, created };
  },
});

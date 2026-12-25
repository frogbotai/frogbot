import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { project, projectPath } from '../fields.js';
import { commit } from '../resources.js';

const change = z.object({
  action: z.enum(['create', 'update', 'delete', 'move', 'chmod']),
  filePath: z.string().min(1),
  previousPath: z.string().min(1).optional(),
  content: z.string().optional(),
  encoding: z.enum(['text', 'base64']).optional(),
  executable: z.boolean().optional(),
});

export const createCommit = defineAction({
  slug: 'createCommit',
  label: { en: 'Create commit' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.commitMessage.split('\n')[0],
          (title) => `committed ${title} to GitLab`,
          'made a GitLab commit',
        )
      : `made ${calls.length} GitLab commits`,
  description:
    'Commit several file changes to a branch at once: create, update, delete, move or chmod. Set startBranch to create the branch from it.',
  input: z.object({
    project,
    branch: z.string().min(1),
    commitMessage: z.string().min(1),
    actions: z.array(change).min(1),
    startBranch: z.string().min(1).optional(),
    authorName: z.string().optional(),
    authorEmail: z.email().optional(),
  }),
  output: commit,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/repository/commits`, commit, {
      method: 'POST',
      body: {
        branch: input.branch,
        commit_message: input.commitMessage,
        start_branch: input.startBranch,
        author_name: input.authorName,
        author_email: input.authorEmail,
        actions: input.actions.map((item) => ({
          action: item.action,
          file_path: item.filePath,
          previous_path: item.previousPath,
          content: item.content,
          encoding: item.encoding,
          execute_filemode: item.executable,
        })),
      },
      signal,
    }),
});

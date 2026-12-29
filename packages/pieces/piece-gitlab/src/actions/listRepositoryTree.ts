import { z } from 'zod';

import { defineAction } from '../define.js';
import { pageFields, pageOutput, pageQuery, project, projectLine, projectPath } from '../fields.js';
import { treeItem } from '../resources.js';

const output = pageOutput(treeItem);

export const listRepositoryTree = defineAction({
  slug: 'listRepositoryTree',
  label: { en: 'List repository tree' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `listed files in GitLab project ${name}`,
          'listed GitLab repository files',
        )
      : `listed GitLab repository files ${calls.length} times`,
  description: 'List the files and folders at a path in the repository, optionally recursively.',
  input: z.object({
    project,
    path: z.string().optional(),
    ref: z.string().optional(),
    recursive: z.boolean().optional(),
    ...pageFields,
  }),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.page(`${projectPath(input.project)}/repository/tree`, treeItem, {
      query: { path: input.path, ref: input.ref, recursive: input.recursive, ...pageQuery(input) },
      signal,
    }),
});

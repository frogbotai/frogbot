import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { filePath, project, projectPath } from '../fields.js';

export const getRawFile = defineAction({
  slug: 'getRawFile',
  label: { en: 'Get raw file' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(calls[0].input.filePath, (path) => `read GitLab file ${path}`, 'read a GitLab file')
      : `read ${calls.length} GitLab files`,
  description: 'Read a file’s content as text. Without ref, reads the default branch.',
  input: z.object({ project, filePath, ref: z.string().min(1).optional() }),
  output: z.object({ content: z.string() }),
  idempotent: true,
  async run({ client, input, signal }) {
    const content = await client.text(
      `${projectPath(input.project)}/repository/files/${encodeURIComponent(input.filePath)}/raw`,
      { query: { ref: input.ref }, signal },
    );

    return { content };
  },
});

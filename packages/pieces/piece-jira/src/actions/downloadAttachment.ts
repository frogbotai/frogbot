import { createPieceFile, filesCollectionSlug, quoted, savedPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { identifier } from '../config.js';
import { defineAction } from '../define.js';
import { attachment } from '../records.js';

export const downloadAttachment = defineAction({
  slug: 'downloadAttachment',
  label: { en: 'Download attachment' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `downloaded Jira attachment ${name}`,
          'downloaded a Jira attachment',
        )
      : `downloaded ${calls.length} Jira attachments`,
  description: 'Save a Jira attachment into FrogBot files, as the caller.',
  input: z.object({
    attachmentId: identifier,
    name: z.string().optional().meta({ description: "The file name; defaults to Jira's." }),
  }),
  output: savedPieceFile.extend({ attachmentId: z.string() }),
  idempotent: false,
  async run({ client, input, req, signal, overrideAccess }) {
    filesCollectionSlug(req, 'Jira');

    const id = encodeURIComponent(input.attachmentId);
    const meta = await client.request(attachment, {
      path: `/attachment/${id}`,
      signal,
    });

    const content = await client.response({
      path: `/attachment/content/${id}`,
      query: { redirect: false },
      headers: { accept: '*/*' },
      signal,
    });

    const file = await createPieceFile(req, 'Jira', {
      overrideAccess,
      file: {
        data: Buffer.from(await content.arrayBuffer()),
        name: input.name ?? meta.filename,
        mimeType: meta.mimeType ?? content.headers.get('content-type')?.split(';')[0]?.trim(),
      },
    });

    return { ...file, attachmentId: meta.id };
  },
});

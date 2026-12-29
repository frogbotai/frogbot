import { pieceFileInput, quoted, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { folderOptions } from './options.js';

const uploaded = z.object({
  id: z.string(),
  name: z.string().optional(),
  path: z.string().optional(),
  url: z.string().optional(),
  defaultHostingUrl: z.string().optional(),
  size: z.number().optional(),
  type: z.string().optional(),
  extension: z.string().optional(),
  access: z.string().optional(),
  parentFolderId: z.string().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

export const uploadFile = defineAction({
  slug: 'uploadFile',
  label: { en: 'Upload file' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.file.name,
          (name) => `uploaded ${name} to HubSpot`,
          'uploaded a file to HubSpot',
        )
      : `uploaded ${calls.length} files to HubSpot`,
  description: "Upload a FrogBot file to a folder in HubSpot's file manager.",
  input: z.object({
    folderId: z.string().regex(/^\d+$/).meta({ label: 'Folder' }),
    accessLevel: z
      .enum(['PUBLIC_INDEXABLE', 'PUBLIC_NOT_INDEXABLE', 'PRIVATE'])
      .meta({ label: 'Access level' }),
    file: pieceFileInput,
  }),
  output: uploaded,
  idempotent: false,
  options: { folderId: folderOptions },
  async run({ client, input, req, signal, overrideAccess }) {
    const file = await readPieceFile(req, 'HubSpot', { id: input.file.fileId, overrideAccess });
    const name = input.file.name || file.filename;
    const form = new FormData();

    form.append('file', new Blob([new Uint8Array(file.data)], { type: file.mimeType }), name);
    form.append('folderId', input.folderId);
    form.append('fileName', name);
    form.append('options', JSON.stringify({ access: input.accessLevel }));

    return client.request(uploaded, {
      method: 'POST',
      path: '/files/v3/files',
      body: form,
      signal,
    });
  },
});

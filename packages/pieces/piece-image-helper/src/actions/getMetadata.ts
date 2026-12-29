import ExifReader from 'exifreader';
import { pieceFileId, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({ image: pieceFileId.meta({ label: 'Image' }) });

export const getMetadata = defineAction({
  slug: 'getMetadata',
  label: 'Get image metadata',
  summary: ({ calls }) =>
    calls.length === 1 ? 'got image metadata' : `got metadata for ${calls.length} images`,
  description: 'Read metadata embedded in an image.',
  input: inputSchema,
  output: z.record(
    z.string(),
    z.object({
      value: z.unknown(),
      description: z.string().optional(),
    }),
  ),
  async run({ input, req, overrideAccess }) {
    const { data } = await readPieceFile(req, 'Image Helper', { id: input.image, overrideAccess });

    return ExifReader.load(data);
  },
});

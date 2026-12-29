import { pieceFileId, savedPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { openImage, saveImage } from '../files.js';

const inputSchema = z.object({
  image: pieceFileId.meta({ label: 'Image' }),
  outputFormat: z.enum(['JPEG', 'PNG', 'TIFF', 'AVIF']),
  resultFileName: z.string().min(1).optional(),
});

const output = z.object({
  file: savedPieceFile,
  sourceMimeType: z.string().min(1),
});

export const convertFormat = defineAction({
  slug: 'convertFormat',
  label: 'Convert image format',
  summary: ({ calls }) =>
    calls.length === 1
      ? `converted an image to ${calls[0].input.outputFormat}`
      : `converted ${calls.length} images`,
  description: 'Convert an image to JPEG, PNG, TIFF, or AVIF.',
  input: inputSchema,
  output,
  async run({ input, req, overrideAccess }) {
    const { image, mimeType } = await openImage({ req, id: input.image, overrideAccess });
    const format = input.outputFormat.toLowerCase() as Lowercase<typeof input.outputFormat>;
    const file = await saveImage({
      req,
      overrideAccess,
      name: input.resultFileName,
      image: image.toFormat(format),
    });

    return { file, sourceMimeType: mimeType };
  },
});

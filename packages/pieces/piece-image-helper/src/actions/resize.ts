import { pieceFileId, savedPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { openImage, saveImage } from '../files.js';

const inputSchema = z.object({
  image: pieceFileId.meta({ label: 'Image' }),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  maintainAspectRatio: z.boolean().default(false),
  resultFileName: z.string().min(1).optional(),
});

export const resize = defineAction({
  slug: 'resize',
  label: 'Resize image',
  summary: ({ calls }) =>
    calls.length === 1
      ? calls[0].input.maintainAspectRatio
        ? `resized an image to ${calls[0].input.width}px wide`
        : `resized an image to ${calls[0].input.width}×${calls[0].input.height}`
      : `resized ${calls.length} images`,
  description: 'Resize an image to the requested dimensions.',
  input: inputSchema,
  output: savedPieceFile,
  async run({ input, req, overrideAccess }) {
    const { image } = await openImage({ req, id: input.image, overrideAccess });

    return saveImage({
      req,
      overrideAccess,
      name: input.resultFileName,
      image: input.maintainAspectRatio
        ? image.resize({ width: input.width })
        : image.resize({ width: input.width, height: input.height, fit: 'fill' }),
    });
  },
});

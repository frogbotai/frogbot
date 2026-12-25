import { pieceFileId, savedPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { openImage, saveImage } from '../files.js';

const inputSchema = z.object({
  image: pieceFileId.meta({ label: 'Image' }),
  left: z.number().int().nonnegative(),
  top: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  resultFileName: z.string().min(1).optional(),
});

export const crop = defineAction({
  slug: 'crop',
  label: 'Crop image',
  summary: ({ calls }) =>
    calls.length === 1
      ? `cropped an image to ${calls[0].input.width}×${calls[0].input.height}`
      : `cropped ${calls.length} images`,
  description: 'Crop a rectangular region from an image.',
  input: inputSchema,
  output: savedPieceFile,
  async run({ input, req, overrideAccess }) {
    const { left, top, width, height } = input;
    const { image } = await openImage({ req, id: input.image, overrideAccess });

    return saveImage({
      req,
      overrideAccess,
      name: input.resultFileName,
      image: image.extract({ left, top, width, height }),
    });
  },
});

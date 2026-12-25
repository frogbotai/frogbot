import { pieceFileId, savedPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { openImage, saveImage } from '../files.js';

const inputSchema = z.object({
  image: pieceFileId.meta({ label: 'Image' }),
  degrees: z.union([z.literal(90), z.literal(180), z.literal(270)]),
  resultFileName: z.string().min(1).optional(),
});

export const rotate = defineAction({
  slug: 'rotate',
  label: 'Rotate image',
  summary: ({ calls }) =>
    calls.length === 1
      ? `rotated an image ${calls[0].input.degrees}°`
      : `rotated ${calls.length} images`,
  description: 'Rotate an image clockwise.',
  input: inputSchema,
  output: savedPieceFile,
  async run({ input, req, overrideAccess }) {
    const { image } = await openImage({ req, id: input.image, overrideAccess });

    return saveImage({
      req,
      overrideAccess,
      name: input.resultFileName,
      image: image.rotate(input.degrees),
    });
  },
});

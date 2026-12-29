import { pieceFileId, savedPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { openImage, saveImage } from '../files.js';

const inputSchema = z.object({
  image: pieceFileId.meta({ label: 'Image' }),
  quality: z
    .union([z.literal(90), z.literal(60)])
    .default(60)
    .describe('JPEG only. A PNG is reduced to 256 colors instead.'),
  format: z.enum(['jpg', 'png']),
  resultFileName: z.string().min(1).optional(),
});

export const compress = defineAction({
  slug: 'compress',
  label: 'Compress image',
  summary: ({ calls }) =>
    calls.length === 1
      ? `compressed an image to ${calls[0].input.format.toUpperCase()}`
      : `compressed ${calls.length} images`,
  description: 'Compress an image to a JPEG or PNG.',
  input: inputSchema,
  output: savedPieceFile,
  async run({ input, req, overrideAccess }) {
    const { image } = await openImage({ req, id: input.image, overrideAccess });

    return saveImage({
      req,
      overrideAccess,
      name: input.resultFileName,
      image:
        input.format === 'jpg'
          ? image.jpeg({ quality: input.quality })
          : image.png({ palette: true }),
    });
  },
});

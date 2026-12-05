import Jimp from 'jimp';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { imageFile, loadImage, savedImage, saveImage } from '../files.js';

const inputSchema = z.object({
  image: imageFile.meta({ label: 'Image' }),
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
  output: savedImage,
  async run({ input, req, overrideAccess }) {
    const source = await loadImage(req, input.image, overrideAccess);
    const image = await Jimp.read(source.data);

    image.resize(input.width, input.maintainAspectRatio ? Jimp.AUTO : input.height);

    const data = await image.getBufferAsync(image.getMIME());

    return saveImage({
      req,
      overrideAccess,
      data,
      name: `${input.resultFileName ?? 'image'}.${image.getExtension()}`,
      mimeType: image.getMIME(),
    });
  },
});

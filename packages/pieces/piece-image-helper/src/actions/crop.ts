import Jimp from 'jimp';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { imageFile, loadImage, savedImage, saveImage } from '../files.js';

const inputSchema = z.object({
  image: imageFile.meta({ label: 'Image' }),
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
  output: savedImage,
  async run({ input, req, overrideAccess }) {
    const source = await loadImage(req, input.image, overrideAccess);
    const image = await Jimp.read(source.data);

    image.crop(input.left, input.top, input.width, input.height);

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

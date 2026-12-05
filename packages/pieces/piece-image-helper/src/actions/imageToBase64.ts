import { z } from 'zod';

import { defineAction } from '../define.js';
import { imageFile, loadImage } from '../files.js';

const inputSchema = z.object({
  image: imageFile.meta({ label: 'Image' }),
  mimeType: z.string().min(1).optional().meta({ label: 'Override MIME type' }),
});

export const imageToBase64 = defineAction({
  slug: 'imageToBase64',
  label: 'Convert image to Base64',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'converted an image to Base64'
      : `converted ${calls.length} images to Base64`,
  description: 'Convert an image to a Base64 data URL.',
  input: inputSchema,
  output: z.string().regex(/^data:[^;,]+;base64,[A-Za-z0-9+/]*={0,2}$/),
  async run({ input, req, overrideAccess }) {
    const image = await loadImage(req, input.image, overrideAccess);

    return `data:${input.mimeType ?? image.mimeType};base64,${image.data.toString('base64')}`;
  },
});

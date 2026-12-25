import type { FrogBotRequest } from 'frogbot';
import { createPieceFile, readPieceFile, type SavedPieceFile } from 'frogbot/pieces';
import convertHeic from 'heic-convert';
import sharp, { type Sharp } from 'sharp';

const formats: Record<string, [extension: string, mimeType: string]> = {
  jpeg: ['jpg', 'image/jpeg'],
  png: ['png', 'image/png'],
  webp: ['webp', 'image/webp'],
  gif: ['gif', 'image/gif'],
  tiff: ['tiff', 'image/tiff'],
  heif: ['avif', 'image/avif'],
};

/**
 * Opens a stored image, turned upright. A HEIC photo becomes a PNG, because sharp can't decode it.
 * A TIFF is written with LZW, because sharp's default drops transparency.
 */
export async function openImage({
  req,
  id,
  overrideAccess,
}: {
  req: FrogBotRequest;
  id: string | number;
  overrideAccess: boolean;
}): Promise<{ image: Sharp; mimeType: string }> {
  const { data, mimeType } = await readPieceFile(req, 'Image Helper', { id, overrideAccess });
  const source = ['image/heic', 'image/heif'].includes(mimeType)
    ? Buffer.from(await convertHeic({ buffer: data, format: 'PNG' }))
    : data;

  const image = sharp(source).autoOrient().tiff({ compression: 'lzw', force: false });

  return { image, mimeType };
}

/** Saves an image in the format it was opened in, unless the caller converted it. */
export async function saveImage({
  req,
  overrideAccess,
  image,
  name = 'image',
}: {
  req: FrogBotRequest;
  overrideAccess: boolean;
  image: Sharp;
  name?: string;
}): Promise<SavedPieceFile> {
  const { data, info } = await image.toBuffer({ resolveWithObject: true });
  const [extension, mimeType] = formats[info.format];

  return createPieceFile(req, 'Image Helper', {
    overrideAccess,
    file: { data, mimeType, name: `${name}.${extension}` },
  });
}

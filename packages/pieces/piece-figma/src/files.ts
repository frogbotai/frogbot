import type { FrogBotRequest } from 'frogbot';
import { createPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

/** A file the piece saved: `id` is what other tools take, `url` stays valid after Figma's expires. */
export const savedFile = z.object({
  id: z.union([z.string(), z.number()]),
  filename: z.string(),
  url: z.string().optional(),
  mimeType: z.string(),
  size: z.number().nonnegative(),
});

export type SavedFile = z.output<typeof savedFile>;

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
};

export const formatTypes = {
  png: 'image/png',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
} as const;

/** The image type from its first bytes, for originals whose download names no usable type. */
export function sniffType(data: Buffer, declared?: string): string {
  if (declared && EXTENSIONS[declared]) return declared;
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }

  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (
    data.subarray(0, 4).toString('latin1') === 'RIFF' &&
    data.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return declared ?? 'application/octet-stream';
}

export function extensionOf(mimeType: string): string {
  return EXTENSIONS[mimeType] ?? 'bin';
}

/** A filename from a Figma name or id: letters, digits, dot, dash and underscore. */
export function safeName(value: string): string {
  return (
    value
      .normalize('NFKD')
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|-+$/g, '')
      .slice(0, 80) || 'figma'
  );
}

/** The pointer a tool's `modelOutput` gives core for a saved file. */
export function filePointer(id: string | number): string {
  return typeof id === 'string' && id.startsWith('asset:') ? id : `file:${id}`;
}

export async function saveFile({
  req,
  data,
  filename,
  mimeType,
  overrideAccess,
}: {
  req: FrogBotRequest;
  data: Buffer;
  filename: string;
  mimeType: string;
  overrideAccess: boolean;
}): Promise<SavedFile> {
  const doc = await createPieceFile(req, 'Figma', {
    file: { data, name: filename, mimeType },
    overrideAccess,
  });

  return {
    id: doc.id,
    filename: typeof doc.filename === 'string' ? doc.filename : filename,
    ...(typeof doc.url === 'string' ? { url: doc.url } : {}),
    mimeType,
    size: data.length,
  };
}

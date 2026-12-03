import type { FrogBotRequest } from 'frogbot';
import { createPieceFile, filesCollectionSlug, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { type GoogleDriveClient, requestOptions } from './client.js';
import { type DriveFile, fileOutput, folderMimeType, type SavedFile } from './schemas.js';

export const fileReference = z.object({
  fileId: z.union([z.string().min(1), z.number()]),
  name: z.string().min(1).optional(),
});

type FileContent = { data: Buffer; name: string; mimeType: string };

export async function loadFile({
  req,
  file,
  overrideAccess,
}: {
  req: FrogBotRequest;
  file: z.output<typeof fileReference>;
  overrideAccess: boolean;
}): Promise<FileContent> {
  const content = await readPieceFile(req, 'Google Drive', {
    id: file.fileId,
    req,
    overrideAccess,
  });

  return { data: content.data, name: file.name ?? content.filename, mimeType: content.mimeType };
}

async function saveFile({
  req,
  data,
  name,
  mimeType,
  overrideAccess,
}: FileContent & { req: FrogBotRequest; overrideAccess: boolean }): Promise<SavedFile> {
  req.signal?.throwIfAborted();
  const doc = await createPieceFile(req, 'Google Drive', {
    file: { data, name, mimetype: mimeType, size: data.length },
    req,
    overrideAccess,
  });

  return {
    id: doc.id,
    name,
    mimeType,
    size: data.length,
    url: typeof doc.url === 'string' ? doc.url : undefined,
  };
}

export function contentBytes(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }

  throw new Error('[frogbot] Google Drive did not return file bytes.');
}

const exportFormats: Record<string, { mimeType: string; extension: string }> = {
  'application/vnd.google-apps.document': {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extension: '.docx',
  },
  'application/vnd.google-apps.spreadsheet': {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extension: '.xlsx',
  },
  'application/vnd.google-apps.presentation': {
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    extension: '.pptx',
  },
};

export async function downloadDriveFile({
  client,
  req,
  fileId,
  name,
  includeSharedDrives,
  metadata,
  overrideAccess,
}: {
  client: GoogleDriveClient;
  req: FrogBotRequest;
  overrideAccess: boolean;
  fileId: string;
  name?: string;
  includeSharedDrives: boolean;
  metadata?: DriveFile;
}): Promise<SavedFile> {
  filesCollectionSlug(req, 'Google Drive');

  const file =
    metadata ??
    fileOutput.parse(
      (
        await client.files.get(
          {
            fileId,
            fields: 'id,name,mimeType',
            supportsAllDrives: includeSharedDrives,
          },
          requestOptions(req),
        )
      ).data,
    );

  if (file.mimeType === folderMimeType) throw new Error('[frogbot] Folders cannot be downloaded.');
  const format = file.mimeType ? exportFormats[file.mimeType] : undefined;
  const response = format
    ? await client.files.export(
        { fileId, mimeType: format.mimeType },
        {
          ...requestOptions(req),
          responseType: 'arraybuffer',
        },
      )
    : await client.files.get(
        { fileId, alt: 'media', supportsAllDrives: includeSharedDrives },
        {
          ...requestOptions(req),
          responseType: 'arraybuffer',
        },
      );

  let filename = name ?? file.name ?? fileId;
  if (format && !filename.toLowerCase().endsWith(format.extension)) filename += format.extension;

  return saveFile({
    req,
    data: contentBytes(response.data),
    name: filename,
    mimeType: format?.mimeType ?? file.mimeType ?? 'application/octet-stream',
    overrideAccess,
  });
}

import type { FrogBotRequest } from 'frogbot';
import {
  createPieceFile,
  filesCollectionSlug,
  type pieceFileInput,
  readPieceFile,
  type SavedPieceFile,
} from 'frogbot/pieces';
import type { z } from 'zod';

import { type GoogleDriveClient, requestOptions } from './client.js';
import { type DriveFile, fileOutput, folderMimeType } from './schemas.js';

export async function loadFile({
  req,
  file,
  overrideAccess,
}: {
  req: FrogBotRequest;
  file: z.output<typeof pieceFileInput>;
  overrideAccess: boolean;
}) {
  const content = await readPieceFile(req, 'Google Drive', {
    id: file.fileId,
    overrideAccess,
  });

  return { data: content.data, name: file.name || content.filename, mimeType: content.mimeType };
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
  signal,
  fileId,
  name,
  includeSharedDrives,
  metadata,
  overrideAccess,
}: {
  client: GoogleDriveClient;
  req: FrogBotRequest;
  signal?: AbortSignal;
  overrideAccess: boolean;
  fileId: string;
  name?: string;
  includeSharedDrives: boolean;
  metadata?: DriveFile;
}): Promise<SavedPieceFile> {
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
          requestOptions(signal),
        )
      ).data,
    );

  if (file.mimeType === folderMimeType) throw new Error('[frogbot] Folders cannot be downloaded.');
  const format = file.mimeType ? exportFormats[file.mimeType] : undefined;
  const response = format
    ? await client.files.export(
        { fileId, mimeType: format.mimeType },
        {
          ...requestOptions(signal),
          responseType: 'arraybuffer',
        },
      )
    : await client.files.get(
        { fileId, alt: 'media', supportsAllDrives: includeSharedDrives },
        {
          ...requestOptions(signal),
          responseType: 'arraybuffer',
        },
      );

  let filename = name ?? file.name ?? fileId;
  if (format && !filename.toLowerCase().endsWith(format.extension)) filename += format.extension;

  return createPieceFile(req, 'Google Drive', {
    overrideAccess,
    file: {
      data: contentBytes(response.data),
      name: filename,
      mimeType: format?.mimeType ?? file.mimeType ?? undefined,
    },
  });
}

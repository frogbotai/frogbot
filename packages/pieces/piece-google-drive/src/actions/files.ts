import { Readable } from 'node:stream';

import { pieceFileInput, quoted, savedPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { type GoogleDriveClient, requestOptions } from '../client.js';
import { defineAction } from '../define.js';
import { contentBytes, downloadDriveFile, loadFile } from '../files.js';
import {
  destination,
  type DriveFile,
  fileInput,
  fileOutput,
  folderMimeType,
  id,
  sharedDrive,
} from '../schemas.js';
import { folderOptions } from './list.js';

async function createDriveFile({
  client,
  signal,
  input,
  file,
  content,
}: {
  client: GoogleDriveClient;
  signal?: AbortSignal;
  input: { parentFolderId?: string; includeSharedDrives: boolean };
  file: { name: string; mimeType?: string };
  content?: { data: Buffer; mimeType: string };
}): Promise<DriveFile> {
  const { data } = await client.files.create(
    {
      requestBody: {
        ...file,
        parents: input.parentFolderId ? [input.parentFolderId] : undefined,
      },
      media: content && { mimeType: content.mimeType, body: Readable.from(content.data) },
      supportsAllDrives: input.includeSharedDrives,
      fields: '*',
    },
    requestOptions(signal),
  );

  return fileOutput.parse(data);
}

const createFolderInput = z.object({ name: id, ...destination });

export const createFolder = defineAction({
  slug: 'createFolder',
  label: { en: 'Create folder' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Google Drive folder ${name}`,
          'created a Google Drive folder',
        )
      : `created ${calls.length} Google Drive folders`,
  description: 'Create a folder in Google Drive.',
  input: createFolderInput,
  output: fileOutput,
  idempotent: false,
  options: { parentFolderId: folderOptions },
  run: ({ client, input, signal }) =>
    createDriveFile({
      client,
      signal,
      input,
      file: { name: input.name, mimeType: folderMimeType },
    }),
});

const createFileInput = z.object({
  name: id,
  text: z.string(),
  mimeType: z.enum(['text/plain', 'text/csv', 'text/xml']).default('text/plain'),
  ...destination,
});

export const createFile = defineAction({
  slug: 'createFile',
  label: { en: 'Create file' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Google Drive file ${name}`,
          'created a Google Drive file',
        )
      : `created ${calls.length} Google Drive files`,
  description: 'Create a text, CSV, or XML file in Google Drive.',
  input: createFileInput,
  output: fileOutput,
  idempotent: false,
  options: { parentFolderId: folderOptions },
  run: ({ client, input, signal }) =>
    createDriveFile({
      client,
      signal,
      input,
      file: { name: input.name, mimeType: input.mimeType },
      content: { data: Buffer.from(input.text), mimeType: input.mimeType },
    }),
});

const uploadFileInput = z.object({ file: pieceFileInput, ...destination });

export const uploadFile = defineAction({
  slug: 'uploadFile',
  label: { en: 'Upload file' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `uploaded ${calls.length} files to Google Drive`;

    const { name } = calls[0].input.file;

    return quoted(
      name,
      (file) => `uploaded ${file} to Google Drive`,
      'uploaded a file to Google Drive',
    );
  },
  description: 'Upload an accessible FrogBot file to Google Drive.',
  input: uploadFileInput,
  output: fileOutput,
  idempotent: false,
  options: { parentFolderId: folderOptions },
  async run({ client, input, req, signal, overrideAccess }) {
    const file = await loadFile({ req, file: input.file, overrideAccess });

    return createDriveFile({ client, signal, input, file: { name: file.name }, content: file });
  },
});

const downloadFileInput = fileInput.extend({ name: id.optional() });

export const downloadFile = defineAction({
  slug: 'downloadFile',
  label: { en: 'Download file' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `downloaded ${calls.length} Google Drive files`;

    const { name } = calls[0].input;

    return quoted(
      name,
      (file) => `downloaded ${file} from Google Drive`,
      'downloaded a Google Drive file',
    );
  },
  description:
    'Download a Drive file into FrogBot files, exporting Google documents to Office formats.',
  input: downloadFileInput,
  output: savedPieceFile,
  idempotent: false,
  run: ({ client, input, req, signal, overrideAccess }) =>
    downloadDriveFile({ client, req, signal, overrideAccess, ...input }),
});

export const getFile = defineAction({
  slug: 'getFile',
  label: { en: 'Get file' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Google Drive file' : `got ${calls.length} Google Drive files`,
  description: 'Get metadata for a Google Drive file or folder.',
  input: fileInput,
  output: fileOutput,
  idempotent: true,
  async run({ client, input, signal }): Promise<DriveFile> {
    return fileOutput.parse(
      (
        await client.files.get(
          {
            fileId: input.fileId,
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(signal),
        )
      ).data,
    );
  },
});

const copyFileInput = fileInput.extend({
  name: id,
  folderId: id,
  mimeType: z
    .enum(['application/vnd.google-apps.spreadsheet', 'application/vnd.google-apps.document'])
    .optional(),
});

export const copyFile = defineAction({
  slug: 'copyFile',
  label: { en: 'Copy file' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `copied a Google Drive file to ${name}`,
          'copied a Google Drive file',
        )
      : `copied ${calls.length} Google Drive files`,
  description:
    'Copy a Drive file into a folder, optionally converting to a Google document or spreadsheet.',
  input: copyFileInput,
  output: fileOutput,
  idempotent: false,
  async run({ client, input, signal }): Promise<DriveFile> {
    return fileOutput.parse(
      (
        await client.files.copy(
          {
            fileId: input.fileId,
            requestBody: { name: input.name, parents: [input.folderId], mimeType: input.mimeType },
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(signal),
        )
      ).data,
    );
  },
});

const exportPdfInput = z.object({ fileId: id, folderId: id, name: id, ...sharedDrive });

export const exportPdf = defineAction({
  slug: 'exportPdf',
  label: { en: 'Export as PDF' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `exported ${name} from Google Drive as PDF`,
          'exported a Google Drive file as PDF',
        )
      : `exported ${calls.length} Google Drive files as PDF`,
  description: 'Export a Google document to PDF and save it in a Drive folder.',
  input: exportPdfInput,
  output: fileOutput,
  idempotent: false,
  async run({ client, input, signal }) {
    const mimeType = 'application/pdf';
    const response = await client.files.export(
      { fileId: input.fileId, mimeType },
      { ...requestOptions(signal), responseType: 'arraybuffer' },
    );

    const name = input.name.toLowerCase().endsWith('.pdf') ? input.name : `${input.name}.pdf`;

    return createDriveFile({
      client,
      signal,
      input: { ...input, parentFolderId: input.folderId },
      file: { name, mimeType },
      content: { data: contentBytes(response.data), mimeType },
    });
  },
});

const moveFileInput = fileInput.extend({ folderId: id });

export const moveFile = defineAction({
  slug: 'moveFile',
  label: { en: 'Move file' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'moved a Google Drive file' : `moved ${calls.length} Google Drive files`,
  description: 'Move a Drive file to a folder, removing its other parents.',
  input: moveFileInput,
  output: fileOutput,
  idempotent: true,
  options: { folderId: folderOptions },
  async run({ client, input, signal }): Promise<DriveFile> {
    const file = (
      await client.files.get(
        {
          fileId: input.fileId,
          fields: '*',
          supportsAllDrives: input.includeSharedDrives,
        },
        requestOptions(signal),
      )
    ).data;

    const parents = file.parents ?? [];
    if (parents.length === 1 && parents[0] === input.folderId) return fileOutput.parse(file);

    return fileOutput.parse(
      (
        await client.files.update(
          {
            fileId: input.fileId,
            removeParents:
              parents.filter((parent) => parent !== input.folderId).join(',') || undefined,
            addParents: parents.includes(input.folderId) ? undefined : input.folderId,
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(signal),
        )
      ).data,
    );
  },
});

export const deleteFile = defineAction({
  slug: 'deleteFile',
  label: { en: 'Delete file' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'deleted a Google Drive file'
      : `deleted ${calls.length} Google Drive files`,
  description: 'Permanently delete a Google Drive file or folder.',
  input: fileInput,
  output: z.object({ deleted: z.literal(true) }),
  idempotent: false,
  async run({ client, input, signal }): Promise<{ deleted: true }> {
    await client.files.delete(
      {
        fileId: input.fileId,
        supportsAllDrives: input.includeSharedDrives,
      },
      requestOptions(signal),
    );

    return { deleted: true };
  },
});

export const trashFile = defineAction({
  slug: 'trashFile',
  label: { en: 'Trash file' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'moved a Google Drive file to trash'
      : `moved ${calls.length} Google Drive files to trash`,
  description: 'Move a Google Drive file or folder to the trash.',
  input: fileInput,
  output: fileOutput,
  idempotent: true,
  async run({ client, input, signal }): Promise<DriveFile> {
    return fileOutput.parse(
      (
        await client.files.update(
          {
            fileId: input.fileId,
            requestBody: { trashed: true },
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(signal),
        )
      ).data,
    );
  },
});

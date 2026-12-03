import { Readable } from 'node:stream';

import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { requestOptions } from '../client.js';
import { defineAction } from '../define.js';
import { contentBytes, downloadDriveFile, fileReference, loadFile } from '../files.js';
import {
  destination,
  type DriveFile,
  fileInput,
  fileOutput,
  folderMimeType,
  id,
  type SavedFile,
  savedFileOutput,
  sharedDrive,
} from '../schemas.js';
import { folderOptions } from './list.js';

const createFolderInput = z.object({ name: id, ...destination });

export type CreateFolderInput = z.input<typeof createFolderInput>;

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
  async run({ client, input, req }): Promise<DriveFile> {
    return fileOutput.parse(
      (
        await client.files.create(
          {
            requestBody: {
              name: input.name,
              mimeType: folderMimeType,
              parents: input.parentFolderId ? [input.parentFolderId] : undefined,
            },
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(req),
        )
      ).data,
    );
  },
});

const createFileInput = z.object({
  name: id,
  text: z.string(),
  mimeType: z.enum(['text/plain', 'text/csv', 'text/xml']).default('text/plain'),
  ...destination,
});

export type CreateFileInput = z.input<typeof createFileInput>;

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
  async run({ client, input, req }): Promise<DriveFile> {
    return fileOutput.parse(
      (
        await client.files.create(
          {
            requestBody: {
              name: input.name,
              mimeType: input.mimeType,
              parents: input.parentFolderId ? [input.parentFolderId] : undefined,
            },
            media: { mimeType: input.mimeType, body: Readable.from(Buffer.from(input.text)) },
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(req),
        )
      ).data,
    );
  },
});

const uploadFileInput = z.object({ file: fileReference, ...destination });

export type UploadFileInput = z.input<typeof uploadFileInput>;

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
  async run({ client, input, req, overrideAccess }): Promise<DriveFile> {
    const file = await loadFile({ req, file: input.file, overrideAccess });

    return fileOutput.parse(
      (
        await client.files.create(
          {
            requestBody: {
              name: file.name,
              parents: input.parentFolderId ? [input.parentFolderId] : undefined,
            },
            media: { mimeType: file.mimeType, body: Readable.from(file.data) },
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(req),
        )
      ).data,
    );
  },
});

const downloadFileInput = fileInput.extend({ name: id.optional() });

export type DownloadFileInput = z.input<typeof downloadFileInput>;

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
  output: savedFileOutput,
  idempotent: false,
  async run({ client, input, req, overrideAccess }): Promise<SavedFile> {
    return downloadDriveFile({ client, req, overrideAccess, ...input });
  },
});

export type GetFileInput = z.input<typeof fileInput>;

export const getFile = defineAction({
  slug: 'getFile',
  label: { en: 'Get file' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Google Drive file' : `got ${calls.length} Google Drive files`,
  description: 'Get metadata for a Google Drive file or folder.',
  input: fileInput,
  output: fileOutput,
  idempotent: true,
  async run({ client, input, req }): Promise<DriveFile> {
    return fileOutput.parse(
      (
        await client.files.get(
          {
            fileId: input.fileId,
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(req),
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

export type CopyFileInput = z.input<typeof copyFileInput>;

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
  async run({ client, input, req }): Promise<DriveFile> {
    return fileOutput.parse(
      (
        await client.files.copy(
          {
            fileId: input.fileId,
            requestBody: { name: input.name, parents: [input.folderId], mimeType: input.mimeType },
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(req),
        )
      ).data,
    );
  },
});

const exportPdfInput = z.object({ fileId: id, folderId: id, name: id, ...sharedDrive });

export type ExportPdfInput = z.input<typeof exportPdfInput>;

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
  async run({ client, input, req }): Promise<DriveFile> {
    const response = await client.files.export(
      {
        fileId: input.fileId,
        mimeType: 'application/pdf',
      },
      { ...requestOptions(req), responseType: 'arraybuffer' },
    );

    return fileOutput.parse(
      (
        await client.files.create(
          {
            requestBody: {
              name: input.name.toLowerCase().endsWith('.pdf') ? input.name : `${input.name}.pdf`,
              parents: [input.folderId],
              mimeType: 'application/pdf',
            },
            media: {
              mimeType: 'application/pdf',
              body: Readable.from(contentBytes(response.data)),
            },
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(req),
        )
      ).data,
    );
  },
});

const moveFileInput = fileInput.extend({ folderId: id });

export type MoveFileInput = z.input<typeof moveFileInput>;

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
  async run({ client, input, req }): Promise<DriveFile> {
    const file = (
      await client.files.get(
        {
          fileId: input.fileId,
          fields: '*',
          supportsAllDrives: input.includeSharedDrives,
        },
        requestOptions(req),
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
          requestOptions(req),
        )
      ).data,
    );
  },
});

export type DeleteFileInput = z.input<typeof fileInput>;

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
  async run({ client, input, req }): Promise<{ deleted: true }> {
    await client.files.delete(
      {
        fileId: input.fileId,
        supportsAllDrives: input.includeSharedDrives,
      },
      requestOptions(req),
    );

    return { deleted: true };
  },
});

export type TrashFileInput = z.input<typeof fileInput>;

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
  async run({ client, input, req }): Promise<DriveFile> {
    return fileOutput.parse(
      (
        await client.files.update(
          {
            fileId: input.fileId,
            requestBody: { trashed: true },
            supportsAllDrives: input.includeSharedDrives,
            fields: '*',
          },
          requestOptions(req),
        )
      ).data,
    );
  },
});

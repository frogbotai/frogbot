import { BlobReader, BlobWriter, getMimeType, ZipReader, ZipWriter } from '@zip.js/zip.js';
import {
  createPieceFile,
  pieceFileId,
  quoted,
  type SavedPieceFile,
  savedPieceFile,
} from 'frogbot/pieces';
import { lookup } from 'mime-types';
import { z } from 'zod';

import { encoding } from './config.js';
import { defineAction } from './define.js';
import { loadFile } from './files.js';

const createFileInput = z.object({
  content: z.string().meta({ label: 'Content' }),
  fileName: z.string().min(1).meta({ label: 'File name' }),
  encoding: encoding.default('utf8').meta({ label: 'Encoding' }),
});

const readFileInput = z.object({
  file: pieceFileId.meta({ label: 'File' }),
  format: z.enum(['text', 'base64']).meta({ label: 'Output format' }),
});

const getFileNameInput = z.object({ file: pieceFileId.meta({ label: 'File' }) });

const checkFileTypeInput = z.object({
  file: pieceFileId.meta({ label: 'File to check' }),
  mimeType: z.string().min(1).meta({ label: 'MIME type' }),
});

const changeFileEncodingInput = z.object({
  inputFile: pieceFileId.meta({ label: 'Source file' }),
  inputEncoding: encoding.meta({ label: 'Source encoding' }),
  outputFileName: z.string().min(1).meta({ label: 'Output file name' }),
  outputEncoding: encoding.meta({ label: 'Output encoding' }),
});

const zipFilesInput = z.object({
  files: z.array(z.object({ file: pieceFileId, filePath: z.string().min(1).optional() })).min(1),
  outputFileName: z.string().min(1).meta({ label: 'Name of zipped file' }),
  password: z
    .string()
    .min(1)
    .optional()
    .meta({ label: 'Password', description: 'Encrypts the ZIP file.' }),
  encryptionMethod: z.enum(['zipcrypto', 'aes-256']).default('zipcrypto').meta({
    label: 'Encryption method',
    description: 'Used with a password. AES-256 is safer; ZipCrypto opens in more apps.',
  }),
});

const unzipFileInput = z.object({
  file: pieceFileId.meta({ label: 'ZIP file' }),
  maxResults: z.number().int().nonnegative().default(0),
  password: z.string().min(1).optional().meta({ label: 'Password' }),
});

export const createFile = defineAction({
  slug: 'createFile',
  label: 'Create file',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(calls[0].input.fileName, (fileName) => `created file ${fileName}`, 'created a file')
      : `created ${calls.length} files`,
  description: 'Create a file from content',
  input: createFileInput,
  output: savedPieceFile,
  async run({ input, req, overrideAccess }) {
    const data = Buffer.from(input.content, input.encoding);

    return createPieceFile(req, 'Files Helper', {
      overrideAccess,
      file: { data, name: input.fileName, mimeType: lookup(input.fileName) || undefined },
    });
  },
});

export const readFile = defineAction({
  slug: 'readFile',
  label: 'Read file',
  summary: ({ calls }) => (calls.length === 1 ? 'read a file' : `read ${calls.length} files`),
  description: 'Read a file as text or Base64',
  input: readFileInput,
  output: z.union([
    z.object({ text: z.string() }),
    z.object({ base64: z.string(), base64WithMimeType: z.string() }),
  ]),
  async run({ input, req, overrideAccess }) {
    const file = await loadFile({ req, overrideAccess, id: input.file });

    if (input.format === 'text') return { text: file.data.toString('utf8') };

    const base64 = file.data.toString('base64');

    return { base64, base64WithMimeType: `data:${file.mimeType};base64,${base64}` };
  },
});

export const getFileName = defineAction({
  slug: 'getFileName',
  label: 'Get file name',
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a file name' : `got ${calls.length} file names`,
  description: 'Get the name of a file',
  input: getFileNameInput,
  output: z.object({ fileName: z.string() }),
  async run({ input, req, overrideAccess }) {
    const file = await loadFile({ req, overrideAccess, id: input.file });

    return { fileName: file.filename };
  },
});

export const checkFileType = defineAction({
  slug: 'checkFileType',
  label: 'Check file type',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.mimeType,
          (mimeType) => `checked whether a file is ${mimeType}`,
          "checked a file's type",
        )
      : `checked ${calls.length} file types`,
  description: 'Check whether a file matches a MIME type',
  input: checkFileTypeInput,
  output: z.object({ mimeType: z.string(), isMatch: z.boolean() }),
  async run({ input, req, overrideAccess }) {
    const file = await loadFile({ req, overrideAccess, id: input.file });
    const mimeType = lookup(file.filename) || 'application/octet-stream';

    return { mimeType, isMatch: mimeType === input.mimeType };
  },
});

export const changeFileEncoding = defineAction({
  slug: 'changeFileEncoding',
  label: 'Change file encoding',
  summary: ({ calls }) =>
    calls.length === 1
      ? `changed a file's encoding to ${calls[0].input.outputEncoding}`
      : `changed the encoding of ${calls.length} files`,
  description: 'Change the encoding of a file',
  input: changeFileEncodingInput,
  output: savedPieceFile,
  async run({ input, req, overrideAccess }) {
    const file = await loadFile({ req, overrideAccess, id: input.inputFile });
    const decoded = file.data.toString(input.inputEncoding);
    const data = Buffer.from(decoded, input.outputEncoding);

    return createPieceFile(req, 'Files Helper', {
      overrideAccess,
      file: {
        data,
        name: input.outputFileName,
        mimeType: lookup(input.outputFileName) || undefined,
      },
    });
  },
});

export const zipFiles = defineAction({
  slug: 'zipFiles',
  label: 'Zip files',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.outputFileName,
          (outputFileName) => `created ZIP file ${outputFileName}`,
          'created a ZIP file',
        )
      : `created ${calls.length} ZIP files`,
  description: 'Create a compressed ZIP file from one or more files',
  input: zipFilesInput,
  output: savedPieceFile,
  async run({ input, req, overrideAccess }) {
    const writer = new BlobWriter('application/zip');
    const zip = new ZipWriter(writer);
    const encryption =
      input.encryptionMethod === 'aes-256'
        ? { encryptionStrength: 3 as const }
        : { zipCrypto: true };

    const options = input.password ? { password: input.password, ...encryption } : {};

    try {
      for (const item of input.files) {
        const file = await loadFile({ req, overrideAccess, id: item.file });
        const path = item.filePath ?? file.filename;

        await zip.add(path, new BlobReader(new Blob([file.data])), options);
      }

      await zip.close();
    } catch (error) {
      await zip.close().catch(() => undefined);

      throw error;
    }

    const data = Buffer.from(await (await writer.getData()).arrayBuffer());

    return createPieceFile(req, 'Files Helper', {
      overrideAccess,
      file: { data, name: input.outputFileName, mimeType: 'application/zip' },
    });
  },
});

export const unzipFile = defineAction({
  slug: 'unzipFile',
  label: 'Unzip file',
  summary: ({ calls }) =>
    calls.length === 1 ? 'unzipped a file' : `unzipped ${calls.length} files`,
  description: 'Extract files from a compressed ZIP file',
  input: unzipFileInput,
  output: z.array(z.object({ file: savedPieceFile, filePath: z.string() })),
  async run({ input, req, overrideAccess }) {
    const file = await loadFile({ req, overrideAccess, id: input.file });
    const reader = new ZipReader(new BlobReader(new Blob([file.data])));

    try {
      const entries = await reader.getEntries();

      if (input.maxResults !== 0 && entries.length > input.maxResults) {
        throw new Error(`Zip file contains more entries than allowed: ${entries.length}`);
      }

      const results: { file: SavedPieceFile; filePath: string }[] = [];

      for (const entry of entries) {
        if (entry.directory) continue;

        const blob = await entry.getData(new BlobWriter(getMimeType(entry.filename)), {
          password: input.password,
        });

        const data = Buffer.from(await blob.arrayBuffer());
        const filename = entry.filename.split('/').pop() || entry.filename;
        const saved = await createPieceFile(req, 'Files Helper', {
          overrideAccess,
          file: { data, name: filename, mimeType: getMimeType(entry.filename) },
        });

        results.push({ file: saved, filePath: entry.filename });
      }

      return results;
    } finally {
      await reader.close();
    }
  },
});

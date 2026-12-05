import type { FrogBotRequest } from 'frogbot';
import { findPieceFile, type PieceRunArgs, quoted } from 'frogbot/pieces';
import { z } from 'zod';

import type { AirtableClient } from '../client.js';
import { defineAction } from '../define.js';
import {
  attachmentOptions,
  baseOptions,
  fieldOptions,
  tableOptions,
  viewOptions,
} from '../options.js';
import { commentSchema, fieldsSchema, recordSchema, selectionSchema } from '../schemas.js';

const recordInput = z.object({
  ...selectionSchema,
  fields: fieldsSchema.meta({ label: 'Fields' }),
});

const identifiedRecordInput = z.object({
  ...selectionSchema,
  recordId: z.string().min(1).meta({ label: 'Record ID' }),
});

const recordsOptions = { baseId: baseOptions, tableId: tableOptions };

function removeEmpty(fields: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => {
      if (value === null || value === undefined || value === '') return false;

      return !Array.isArray(value) || value.length > 0;
    }),
  );
}

export const createRecord = defineAction({
  slug: 'createRecord',
  label: { en: 'Create record' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'created an Airtable record' : `created ${calls.length} Airtable records`,
  description: 'Create a record in a table.',
  input: recordInput,
  output: recordSchema,
  options: recordsOptions,
  async run({ client, input, req }) {
    return client.request({
      method: 'POST',
      path: `/${input.baseId}/${input.tableId}`,
      body: { fields: removeEmpty(input.fields), typecast: true },
      signal: req.signal ?? undefined,
    });
  },
});

const findRecordsInput = z.object({
  ...selectionSchema,
  searchField: z.string().min(1).meta({ label: 'Search field' }),
  searchValue: z.string().meta({ label: 'Search value' }),
  viewId: z.string().optional().meta({ label: 'View' }),
});

export const findRecords = defineAction({
  slug: 'findRecords',
  label: { en: 'Find records' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.searchValue,
          (searchValue) => `searched Airtable records for ${searchValue}`,
          'searched Airtable records',
        )
      : `searched Airtable records ${calls.length} times`,
  description: 'Find records containing a value in a selected field.',
  input: findRecordsInput,
  output: z.array(recordSchema),
  options: {
    ...recordsOptions,
    searchField: fieldOptions,
    viewId: viewOptions,
  },
  async run({ client, input, req }) {
    const page = await client.request({
      path: `/${input.baseId}/${input.tableId}`,
      query: {
        filterByFormula: `FIND(${JSON.stringify(input.searchValue)},{${input.searchField}})`,
        view: input.viewId,
      },
      signal: req.signal ?? undefined,
    });

    return z.object({ records: z.array(recordSchema) }).parse(page).records;
  },
});

const mutateRecordInput = identifiedRecordInput.extend({
  fields: fieldsSchema.meta({ label: 'Fields' }),
});

async function patchRecord({
  client,
  input,
  req,
  clean,
}: PieceRunArgs<z.output<typeof mutateRecordInput>, object, AirtableClient> & { clean: boolean }) {
  const fields = clean
    ? Object.fromEntries(
        Object.entries(input.fields).map(([key, value]) => [
          key,
          value === '' || value === undefined ? null : value,
        ]),
      )
    : removeEmpty(input.fields);

  const record = await client.request({
    method: 'PATCH',
    path: `/${input.baseId}/${input.tableId}/${input.recordId}`,
    body: { fields },
    signal: req.signal ?? undefined,
  });

  return recordSchema.parse(record);
}

export const updateRecord = defineAction({
  slug: 'updateRecord',
  label: { en: 'Update record' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'updated an Airtable record' : `updated ${calls.length} Airtable records`,
  description: 'Update non-empty fields in a record.',
  input: mutateRecordInput,
  output: recordSchema,
  options: recordsOptions,
  async run(args) {
    return patchRecord({ ...args, clean: false });
  },
});

export const cleanRecord = defineAction({
  slug: 'cleanRecord',
  label: { en: 'Clean record' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'updated and cleared an Airtable record'
      : `updated and cleared ${calls.length} Airtable records`,
  description: 'Update a record and clear fields with empty values.',
  input: mutateRecordInput,
  output: recordSchema,
  options: recordsOptions,
  async run(args) {
    return patchRecord({ ...args, clean: true });
  },
});

export const deleteRecord = defineAction({
  slug: 'deleteRecord',
  label: { en: 'Delete record' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'deleted an Airtable record' : `deleted ${calls.length} Airtable records`,
  description: 'Delete a record from a table.',
  input: identifiedRecordInput,
  output: z.object({ id: z.string(), deleted: z.boolean() }).passthrough(),
  options: recordsOptions,
  async run({ client, input, req }) {
    return client.request({
      method: 'DELETE',
      path: `/${input.baseId}/${input.tableId}/${input.recordId}`,
      signal: req.signal ?? undefined,
    });
  },
});

const getRecordInput = identifiedRecordInput;

export const getRecord = defineAction({
  slug: 'getRecord',
  label: { en: 'Get record' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got an Airtable record' : `got ${calls.length} Airtable records`,
  description: 'Get one record by ID.',
  input: getRecordInput,
  output: recordSchema,
  options: recordsOptions,
  async run({ client, input, req }) {
    return client.request({
      path: `/${input.baseId}/${input.tableId}/${input.recordId}`,
      signal: req.signal ?? undefined,
    });
  },
});

const commentInput = identifiedRecordInput.extend({
  text: z.string().min(1).meta({ label: 'Comment text' }),
  parentCommentId: z.string().optional().meta({ label: 'Parent comment ID' }),
});

export const addRecordComment = defineAction({
  slug: 'addRecordComment',
  label: { en: 'Add record comment' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'commented on an Airtable record'
      : `added ${calls.length} Airtable comments`,
  description: 'Add a comment or threaded reply to a record.',
  input: commentInput,
  output: commentSchema,
  options: recordsOptions,
  async run({ client, input, req }) {
    return client.request({
      method: 'POST',
      path: `/${input.baseId}/${input.tableId}/${input.recordId}/comments`,
      body: { text: input.text, parentCommentId: input.parentCommentId },
      signal: req.signal ?? undefined,
    });
  },
});

const uploadInput = z.object({
  ...selectionSchema,
  recordId: z.string().min(1).meta({ label: 'Record ID' }),
  attachmentFieldId: z.string().min(1).meta({ label: 'Attachment field' }),
  fileId: z.union([z.string(), z.number()]).meta({ label: 'File' }),
  contentType: z.string().min(1).meta({ label: 'File content type' }),
  filename: z.string().optional().meta({ label: 'File name' }),
});

async function loadFile(req: FrogBotRequest, fileId: string | number, overrideAccess: boolean) {
  const doc = await findPieceFile(req, 'Airtable', {
    id: fileId,
    depth: 0,
    req,
    overrideAccess,
  });

  if (typeof doc.url !== 'string') throw new Error(`File '${fileId}' is unavailable.`);

  const config = await req.frogbot.config._internal.payloadConfig;
  const base = new URL(config.serverURL || req.url!);
  const url = new URL(doc.url, base);

  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Invalid file URL.');
  }

  const headers = new Headers();

  if (url.origin === base.origin) {
    for (const name of ['authorization', 'cookie']) {
      const value = req.headers.get(name);

      if (value) headers.set(name, value);
    }
  }

  const response = await fetch(url, {
    headers,
    signal: req.signal ?? undefined,
    redirect: 'error',
  });

  if (!response.ok) throw new Error(`File '${fileId}' is unavailable (${response.status}).`);

  return {
    base64: Buffer.from(await response.arrayBuffer()).toString('base64'),
    filename: String(doc.filename ?? 'upload'),
  };
}

export const uploadAttachment = defineAction({
  slug: 'uploadAttachment',
  label: { en: 'Upload attachment' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.filename,
          (filename) => `uploaded ${filename} to Airtable`,
          'uploaded a file to Airtable',
        )
      : `uploaded ${calls.length} files to Airtable`,
  description: 'Upload a FrogBot file to an attachment field.',
  input: uploadInput,
  output: recordSchema,
  options: {
    ...recordsOptions,
    attachmentFieldId: attachmentOptions,
  },
  async run({ client, input, req, overrideAccess }) {
    const file = await loadFile(req, input.fileId, overrideAccess);

    return client.request({
      method: 'POST',
      baseUrl: 'https://content.airtable.com/v0',
      path: `/${input.baseId}/${input.recordId}/${input.attachmentFieldId}/uploadAttachment`,
      body: {
        contentType: input.contentType,
        file: file.base64,
        filename: input.filename ?? file.filename,
      },
      signal: req.signal ?? undefined,
    });
  },
});

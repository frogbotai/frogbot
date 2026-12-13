import { z } from 'zod';

import type { Where } from '../../types/payload.js';
import { isRecord } from '../../utilities/isRecord.js';
import type { Tool } from '../types.js';
import {
  collectionOf,
  dataSchema,
  idSchema,
  named,
  type RecordDoc,
  type RecordToolOptions,
  type Setup,
  setup,
  whereSchema,
} from './shared.js';

function createInputOf(collection: Setup['collection']) {
  return z.object({ collection, data: dataSchema }).strict();
}

/**
 * The `create_record` tool: creates a record in the listed collections, as the run's user, and
 * returns it. Asks a person first unless `approval` says otherwise.
 */
export function createRecord(
  options: RecordToolOptions,
): Tool<ReturnType<typeof createInputOf>, RecordDoc> {
  const { name, listed, collection } = setup('createRecord', options);

  return {
    slug: 'create_record',
    label: { en: 'Create record' },
    summary: ({ calls }) => named(calls, 'created a record in'),
    description: `Create a record in one of these collections: ${listed}. Returns the saved record.`,
    inputSchema: createInputOf(collection),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    approval: options.approval ?? 'ask',
    async execute(input, ctx) {
      return ctx.req.frogbot.create({
        collection: collectionOf(name, input.collection, ctx),
        data: input.data,
        depth: 0,
        req: ctx.req,
        overrideAccess: ctx.overrideAccess,
      });
    },
  };
}

const targetShape = {
  id: idSchema.optional().describe('The one record to change. Send `id` or `where`.'),
  where: whereSchema
    .optional()
    .describe(
      "Every record that matches, such as { status: { equals: 'open' } }. Send `id` or `where`.",
    ),
};

function narrows(where: unknown): boolean {
  if (!isRecord(where)) return false;

  return Object.entries(where).some(([key, value]) => {
    if (key === 'and') return Array.isArray(value) && value.some(narrows);
    if (key === 'or') return Array.isArray(value) && value.length > 0 && value.every(narrows);

    return isRecord(value) && Object.entries(value).some(isCondition);
  });
}

const listOperators = new Set(['in', 'not_in', 'all']);

function isCondition([operator, value]: [string, unknown]): boolean {
  return !listOperators.has(operator) || Array.isArray(value);
}

function oneTarget({ id, where }: { id?: unknown; where?: Record<string, unknown> }): boolean {
  if (where === undefined) return id !== undefined;

  return id === undefined && narrows(where);
}

const targetMessage = {
  message: 'Send either `id` or a `where` with at least one condition, not both.',
};

type RecordError = { id: number | string; message: string };

function updateInputOf(collection: Setup['collection']) {
  return z
    .object({
      collection,
      ...targetShape,
      data: dataSchema.describe('Only the fields to change. Fields left out keep their values.'),
    })
    .strict()
    .refine(oneTarget, targetMessage);
}

/**
 * The `update_records` tool: changes only the fields it is sent, on one record by `id` or on every
 * record a `where` matches, in the listed collections, as the run's user. Returns the saved
 * records, and an error for each match the user may not change. Asks a person first unless
 * `approval` says otherwise.
 */
export function updateRecords(
  options: RecordToolOptions,
): Tool<ReturnType<typeof updateInputOf>, { docs: RecordDoc[]; errors: RecordError[] }> {
  const { name, listed, collection } = setup('updateRecords', options);

  return {
    slug: 'update_records',
    label: { en: 'Update records' },
    summary: ({ calls }) => named(calls, 'updated'),
    description: `Change fields of one record by id, or of every record that matches a where query, in one of these collections: ${listed}. Send only the fields to change. Returns the saved records.`,
    inputSchema: updateInputOf(collection),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    approval: options.approval ?? 'ask',
    async execute(input, ctx) {
      const args = {
        collection: collectionOf(name, input.collection, ctx),
        data: input.data,
        depth: 0,
        req: ctx.req,
        overrideAccess: ctx.overrideAccess,
      };

      if (input.id !== undefined) {
        return { docs: [await ctx.req.frogbot.update({ ...args, id: input.id })], errors: [] };
      }

      const { docs, errors } = await ctx.req.frogbot.update({
        ...args,
        where: input.where as Where,
      });

      return { docs, errors: errors.map(({ id, message }) => ({ id, message })) };
    },
  };
}

function deleteInputOf(collection: Setup['collection']) {
  return z
    .object({ collection, ...targetShape })
    .strict()
    .refine(oneTarget, targetMessage);
}

/**
 * The `delete_records` tool: deletes one record by `id`, or every record a `where` matches, in the
 * listed collections, as the run's user. Returns the deleted ids, and an error for each match the
 * user may not delete. Asks a person first unless `approval` says otherwise.
 */
export function deleteRecords(
  options: RecordToolOptions,
): Tool<ReturnType<typeof deleteInputOf>, { ids: (number | string)[]; errors: RecordError[] }> {
  const { name, listed, collection } = setup('deleteRecords', options);

  return {
    slug: 'delete_records',
    label: { en: 'Delete records' },
    summary: ({ calls }) => named(calls, 'deleted from'),
    description: `Delete one record by id, or every record that matches a where query, in one of these collections: ${listed}.`,
    inputSchema: deleteInputOf(collection),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    approval: options.approval ?? 'ask',
    async execute(input, ctx) {
      const args = {
        collection: collectionOf(name, input.collection, ctx),
        depth: 0,
        req: ctx.req,
        overrideAccess: ctx.overrideAccess,
      };

      if (input.id !== undefined) {
        const deleted = await ctx.req.frogbot.delete({ ...args, id: input.id });

        return { ids: [deleted.id], errors: [] };
      }

      const { docs, errors } = await ctx.req.frogbot.delete({
        ...args,
        where: input.where as Where,
      });

      return {
        ids: docs.map(({ id }) => id),
        errors: errors.map(({ id, message }) => ({ id, message })),
      };
    },
  };
}

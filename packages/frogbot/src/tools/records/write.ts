import { z } from 'zod';

import { toPayloadRequest } from '../../seams/request.js';
import type { CollectionSlug } from '../../types/generated.js';
import type { Where } from '../../types/payload.js';
import { isRecord } from '../../utilities/isRecord.js';
import type { Tool, ToolCtx } from '../types.js';
import { type FixedChange, fixedChanges, type RecordChange, recordChanges } from './changes.js';
import {
  collectionOf,
  dataSchema,
  idSchema,
  named,
  oneAtATime,
  type RecordDoc,
  recordSource,
  type RecordToolOptions,
  type Setup,
  setup,
  whereSchema,
} from './shared.js';

const drafts =
  "In a collection with drafts, the change is saved as a draft; send _status: 'published' in data to publish it. To read a saved draft later, call get_record or find_records with draft: true.";

function savesDraft(data: Record<string, unknown>): boolean {
  return data._status !== 'published';
}

function createInputOf(collection: Setup['collection']) {
  return z.object({ collection, data: dataSchema }).strict();
}

/**
 * The `create_record` tool: creates a record in the listed collections, as the run's user, and
 * returns it, listing it as a source. Asks a person first unless `approval` says otherwise.
 */
export function createRecord(
  options: RecordToolOptions,
): Tool<ReturnType<typeof createInputOf>, RecordDoc> {
  const { name, listed, collection } = setup('createRecord', options);

  return {
    slug: 'create_record',
    label: { en: 'Create record' },
    summary: ({ calls }) => named(calls, 'created a record in'),
    description: `Create a record in one of these collections: ${listed}. Returns the saved record. ${drafts}`,
    inputSchema: createInputOf(collection),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    approval: options.approval ?? 'ask',
    execute(input, ctx) {
      return oneAtATime(ctx, () =>
        ctx.req.frogbot.create({
          collection: collectionOf(name, input.collection, ctx),
          data: input.data,
          draft: savesDraft(input.data),
          depth: 0,
          req: ctx.req,
          overrideAccess: ctx.overrideAccess,
        }),
      );
    },
    sources: (doc, ctx, input) =>
      doc.id === undefined ? [] : [recordSource(ctx, input.collection, doc)],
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

type Target = { collection: CollectionSlug; id?: number | string; where?: Record<string, unknown> };

type UpdateResult = {
  docs: RecordDoc[];
  errors: RecordError[];
  changes?: RecordChange[];
  fixed?: FixedChange[];
};

async function update(
  ctx: ToolCtx,
  { id, where, ...args }: Target & { data: Record<string, unknown>; draft?: boolean },
): Promise<UpdateResult> {
  const shared = { ...args, depth: 0, req: ctx.req, overrideAccess: ctx.overrideAccess };

  if (id === undefined) {
    const result = await ctx.req.frogbot.update({ ...shared, where: where as Where });

    return { docs: result.docs, errors: result.errors.map(errorOf) };
  }

  const before = undoable(ctx, args) ? await readBefore(ctx, args.collection, id) : undefined;
  const doc = await ctx.req.frogbot.update({ ...shared, id });
  const diff = before && { ctx, collection: args.collection, data: args.data, before, after: doc };
  const changes = diff ? recordChanges(diff) : [];
  const fixed = diff && changes.length ? fixedChanges(diff) : [];

  return {
    docs: [doc],
    errors: [],
    ...(changes.length ? { changes } : {}),
    ...(fixed.length ? { fixed } : {}),
  };
}

function hasDrafts(ctx: ToolCtx, collection: CollectionSlug): boolean {
  return Boolean(
    toPayloadRequest(ctx.req).payload.collections[collection]?.config.versions?.drafts,
  );
}

function undoable(
  ctx: ToolCtx,
  { collection, data }: { collection: CollectionSlug; data: Record<string, unknown> },
) {
  return (
    ctx.agent.chatId !== undefined &&
    Boolean(ctx.agent.toolCallId) &&
    (!hasDrafts(ctx, collection) || savesDraft(data))
  );
}

function readBefore(ctx: ToolCtx, collection: CollectionSlug, id: number | string) {
  return ctx.req.frogbot
    .findByID({
      collection,
      id,
      depth: 0,
      draft: hasDrafts(ctx, collection),
      fallbackLocale: 'none',
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
    })
    .then(
      (doc) => doc,
      () => undefined,
    );
}

function errorOf({ id, message }: RecordError): RecordError {
  return { id, message };
}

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
 * records, listing them as sources, and an error for each match the user may not change. In a chat,
 * an update by `id` that saves a draft (or any save, without drafts) also returns `changes`: one
 * signed `RecordChange` per plain field it changed, which the chat can undo one at a time, and
 * `fixed`, the other fields it changed, which it can't. Asks a
 * person first unless `approval` says otherwise.
 */
export function updateRecords(
  options: RecordToolOptions,
): Tool<ReturnType<typeof updateInputOf>, UpdateResult> {
  const { name, listed, collection } = setup('updateRecords', options);

  return {
    slug: 'update_records',
    label: { en: 'Update records' },
    component: '@frogbotai/ui/chat#UpdateRecordsToolRender',
    ownRow: true,
    summary: ({ calls }) => named(calls, 'updated'),
    description: `Change fields of one record by id, or of every record that matches a where query, in one of these collections: ${listed}. Send only the fields to change. Returns the saved records. ${drafts}`,
    inputSchema: updateInputOf(collection),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    approval: options.approval ?? 'ask',
    execute(input, ctx) {
      return oneAtATime(ctx, () =>
        update(ctx, {
          collection: collectionOf(name, input.collection, ctx),
          id: input.id,
          where: input.where,
          data: input.data,
          draft: savesDraft(input.data),
        }),
      );
    },
    sources: ({ docs = [] }, ctx, input) =>
      docs.map((doc) => recordSource(ctx, input.collection, doc)),
  };
}

function trashes(ctx: ToolCtx, collection: CollectionSlug): boolean {
  return toPayloadRequest(ctx.req).payload.collections[collection]?.config.trash === true;
}

async function remove(
  ctx: ToolCtx,
  { id, where, ...args }: Target,
): Promise<{ docs: RecordDoc[]; errors: RecordError[] }> {
  const shared = { ...args, depth: 0, req: ctx.req, overrideAccess: ctx.overrideAccess };

  if (id !== undefined) {
    return { docs: [await ctx.req.frogbot.delete({ ...shared, id })], errors: [] };
  }

  const result = await ctx.req.frogbot.delete({ ...shared, where: where as Where });

  return { docs: result.docs, errors: result.errors.map(errorOf) };
}

function deleteInputOf(collection: Setup['collection']) {
  return z
    .object({ collection, ...targetShape })
    .strict()
    .refine(oneTarget, targetMessage);
}

/**
 * The `delete_records` tool: deletes one record by `id`, or every record a `where` matches, in the
 * listed collections, as the run's user. In a collection with `trash`, it moves them to the trash,
 * as the admin does. Returns the deleted ids, and an error for each match the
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
    execute(input, ctx) {
      return oneAtATime(ctx, async () => {
        const target = {
          collection: collectionOf(name, input.collection, ctx),
          id: input.id,
          where: input.where,
        };

        const { docs, errors } = trashes(ctx, target.collection)
          ? await update(ctx, { ...target, data: { deletedAt: new Date().toISOString() } })
          : await remove(ctx, target);

        return { ids: docs.map(({ id }) => id), errors };
      });
    },
  };
}

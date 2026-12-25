import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import { getTranslation } from '@payloadcms/translations';
import type { FlattenedField } from 'payload';

import type { DocID } from '../../collections/config/types.js';
import { toPayloadRequest } from '../../seams/request.js';
import type { CollectionSlug } from '../../types/generated.js';
import type { FrogBotRequest } from '../../types/request.js';
import { isRecord } from '../../utilities/isRecord.js';
import type { ToolCtx } from '../types.js';
import type { RecordDoc } from './shared.js';

/**
 * One field `update_records` changed on one record, which `POST /frogbot/chat/undo` can set back.
 * `signature` is an HMAC with the app's `secret`, so a client can't edit `old` or `new`. `state`
 * becomes `'undone'` once the field is set back.
 */
export type RecordChange = {
  id: string;
  collection: CollectionSlug;
  recordId: DocID;
  field: string;
  locale?: string;
  old: unknown;
  new: unknown;
  /** The field's label, for the chat's row. Not signed: it only names what the row shows. */
  label?: string;
  /** The labels of a select or radio field's `old` and `new` options, for the chat's row. */
  oldLabel?: string;
  newLabel?: string;
  /** The record's `updatedAt` after the save, for the record of what happened. */
  updatedAt?: string;
  state: 'undoable' | 'undone';
  signature: string;
};

/** A field `update_records` changed that Undo can't set back, such as a relationship. */
export type FixedChange = { field: string; label?: string };

/** Where a change was made: the chat and the tool call, which its signature binds it to. */
export type ChangeOrigin = { chatId: DocID; toolCallId: string };

const scalarTypes = new Set([
  'text',
  'textarea',
  'email',
  'number',
  'date',
  'select',
  'radio',
  'checkbox',
]);

const systemFields = new Set(['id', '_status', 'createdAt', 'updatedAt', 'deletedAt']);

/** Stored JSON form, so a `Date` and its ISO string, or `undefined` and `null`, compare equal. */
export function storedValue(value: unknown): unknown {
  if (value === undefined) return null;

  return JSON.parse(JSON.stringify(value)) as unknown;
}

export function sameValue(a: unknown, b: unknown): boolean {
  return isDeepStrictEqual(storedValue(a), storedValue(b));
}

function undoableField(req: FrogBotRequest, collection: CollectionSlug, name: string) {
  if (systemFields.has(name)) return undefined;

  const config = toPayloadRequest(req).payload.collections[collection]?.config;
  const field = config?.flattenedFields.find(
    (candidate: FlattenedField) => candidate.name === name,
  );

  if (!field || !scalarTypes.has(field.type) || ('virtual' in field && field.virtual)) {
    return undefined;
  }

  if ('hasMany' in field && field.hasMany) return undefined;

  return field;
}

function localeOf(req: FrogBotRequest, field: FlattenedField): string | undefined {
  const { locale } = toPayloadRequest(req);

  if (!('localized' in field) || !field.localized) return undefined;

  return typeof locale === 'string' && locale !== 'all' ? locale : undefined;
}

type Label = Exclude<Parameters<typeof getTranslation>[0], undefined>;

function text(label: false | Label | undefined, req: FrogBotRequest): string | undefined {
  if (label === false || label === undefined) return undefined;

  const translated: unknown = getTranslation(label, req.i18n);

  return typeof translated === 'string' && translated.trim() ? translated : undefined;
}

function optionLabel(req: FrogBotRequest, field: FlattenedField, value: unknown) {
  if (field.type !== 'select' && field.type !== 'radio') return undefined;

  for (const option of field.options) {
    if (typeof option !== 'string' && option.value === value) {
      return typeof option.label === 'string' || typeof option.label === 'object'
        ? text(option.label, req)
        : undefined;
    }
  }

  return undefined;
}

/** The label of the option a select or radio field holds, such as `Won` for `won`. */
export function currentLabel(req: FrogBotRequest, change: RecordChange, value: unknown) {
  const field = undoableField(req, change.collection, change.field);

  return field ? optionLabel(req, field, value) : undefined;
}

function labels(req: FrogBotRequest, field: FlattenedField, old: unknown, next: unknown) {
  const label = text('label' in field ? field.label : undefined, req);
  const oldLabel = optionLabel(req, field, old);
  const newLabel = optionLabel(req, field, next);

  return {
    ...(label ? { label } : {}),
    ...(oldLabel ? { oldLabel } : {}),
    ...(newLabel ? { newLabel } : {}),
  };
}

function signed(
  secret: string,
  origin: ChangeOrigin,
  change: Omit<RecordChange, 'signature' | 'state'>,
) {
  const fields = [
    String(origin.chatId),
    origin.toolCallId,
    change.id,
    change.collection,
    String(change.recordId),
    change.field,
    change.locale ?? null,
    storedValue(change.old),
    storedValue(change.new),
  ];

  return createHmac('sha256', secret).update(JSON.stringify(fields)).digest('hex');
}

/** Whether a stored change is one this app signed for that chat and call, unedited. */
export function verifyChange(secret: string, origin: ChangeOrigin, change: RecordChange): boolean {
  if (typeof change.signature !== 'string') return false;

  const expected = Buffer.from(signed(secret, origin, change), 'hex');
  const actual = Buffer.from(change.signature, 'hex');

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Whether a tool output carries `changes`, and the one with this id. */
export function findChange(output: unknown, changeId: string): RecordChange | undefined {
  if (!isRecord(output) || !Array.isArray(output.changes)) return undefined;

  return (output.changes as unknown[]).find(
    (change): change is RecordChange => isRecord(change) && change.id === changeId,
  );
}

type ChangesProps = {
  ctx: ToolCtx;
  collection: CollectionSlug;
  data: Record<string, unknown>;
  before: RecordDoc;
  after: RecordDoc;
};

/**
 * The undoable changes of an update by `id`: one per scalar field the call sent whose saved value
 * differs from the one before. None outside a chat's tool call, which nothing could undo from.
 */
export function recordChanges({
  ctx,
  collection,
  data,
  before,
  after,
}: ChangesProps): RecordChange[] {
  const { chatId, toolCallId } = ctx.agent;

  if (chatId === undefined || !toolCallId) return [];

  const origin = { chatId, toolCallId };
  const changes: RecordChange[] = [];

  for (const name of Object.keys(data)) {
    const field = undoableField(ctx.req, collection, name);

    if (!field || after[name] === undefined || sameValue(before[name], after[name])) continue;

    const locale = localeOf(ctx.req, field);
    const change = {
      id: randomUUID(),
      collection,
      recordId: after.id,
      field: name,
      ...(locale ? { locale } : {}),
      old: storedValue(before[name]),
      new: storedValue(after[name]),
      ...(typeof after.updatedAt === 'string' ? { updatedAt: after.updatedAt } : {}),
    };

    changes.push({
      ...change,
      ...labels(ctx.req, field, change.old, change.new),
      state: 'undoable',
      signature: signed(ctx.req.frogbot.secret, origin, change),
    });
  }

  return changes;
}

/**
 * The fields an update by `id` changed that aren't in its `changes`, such as a relationship or an
 * array, so the chat can show them without Undo. Unchanged and unreadable fields are left out.
 */
export function fixedChanges({
  ctx,
  collection,
  data,
  before,
  after,
}: ChangesProps): FixedChange[] {
  const config = toPayloadRequest(ctx.req).payload.collections[collection]?.config;
  const fixed: FixedChange[] = [];

  for (const name of Object.keys(data)) {
    if (systemFields.has(name) || undoableField(ctx.req, collection, name)) continue;

    const field = config?.flattenedFields.find(
      (candidate: FlattenedField) => candidate.name === name,
    );

    if (!field || after[name] === undefined || sameValue(before[name], after[name])) continue;

    const label = text('label' in field ? field.label : undefined, ctx.req);

    fixed.push({ field: name, ...(label ? { label } : {}) });
  }

  return fixed;
}

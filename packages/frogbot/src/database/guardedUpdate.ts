import { isDeepStrictEqual } from 'node:util';

import type { FlattenedField, Payload, PayloadRequest, SanitizedCollectionConfig } from 'payload';
import { commitTransaction, createPayloadRequest, initTransaction, killTransaction } from 'payload';

import type { DocID, UpdateArgs } from '../collections/config/types.js';
import { attachRegisteredFrogBot } from '../config/attachFrogBot.js';
import { frogbotError } from '../errors/catalog.js';
import type { FrogBotLocalAPI } from '../localAPI.js';
import { toFrogBotLocalAPI, toPayloadRequest } from '../seams/request.js';
import type { CollectionSlug } from '../types/generated.js';
import { lockDocuments } from './documentLock.js';

type Update = FrogBotLocalAPI['update'];

/**
 * `update` with `ifUnchanged`: inside one transaction it locks the record, reads it (the latest
 * draft on a collection with drafts), throws `doc.conflict` when a listed field holds another
 * value, and only then runs the ordinary update with its hooks, validation and drafts.
 */
export function guardedUpdate(payload: Payload, update: Update): Update {
  const local = toFrogBotLocalAPI(payload);

  return (async (args: UpdateArgs<CollectionSlug>) => {
    if (args.ifUnchanged === undefined) return 'id' in args ? update(args) : update(args);

    if (!('id' in args)) {
      throw frogbotError('request.invalid', {
        detail: '`ifUnchanged` needs an `id`: it guards one document, not a `where` update.',
      });
    }

    const { ifUnchanged, ...rest } = args;

    if (rest.disableTransaction) {
      throw frogbotError('request.invalid', {
        detail:
          '`ifUnchanged` runs its check and write in one transaction, so it can\u2019t be used with `disableTransaction`.',
      });
    }

    const req = rest.req ?? attachRegisteredFrogBot(await createPayloadRequest({ payload }));
    const payloadReq = toPayloadRequest(req);
    const ownsTransaction = await initTransaction(payloadReq);

    try {
      const { config } = payload.collections[rest.collection] ?? {};
      const drafts = Boolean(config?.versions?.drafts);

      await lockDocuments({ req, collection: rest.collection, ids: [rest.id], shared: false });

      const read = (overrideAccess: boolean | undefined): Promise<Record<string, unknown>> =>
        local.findByID({
          collection: rest.collection,
          id: rest.id,
          depth: 0,
          draft: drafts,
          locale: rest.locale,
          fallbackLocale: 'none',
          overrideAccess,
          user: rest.user,
          trash: rest.trash,
          req,
        });

      const current = await read(rest.overrideAccess);
      const paths = Object.entries(ifUnchanged);
      const fields = config?.flattenedFields ?? [];
      const guarded =
        !rest.overrideAccess &&
        paths.some(([path]) =>
          fieldsOn(fields, path).some((field) => field.hidden || field.access?.read),
        );

      const stored = guarded ? await read(true) : current;

      for (const [path, expected] of paths) {
        const value = valueAt(current, path);

        if (guarded && config && !(await canRead({ config, path, doc: stored, req: payloadReq }))) {
          throw frogbotError('doc.conflict', {
            detail: `'${path}' can't be read by this caller, so \`ifUnchanged\` can't check it.`,
            data: { field: path, expected: normalize(expected) },
          });
        }

        if (!isDeepStrictEqual(normalize(value), normalize(expected))) {
          throw frogbotError('doc.conflict', {
            detail: `'${path}' no longer holds the value \`ifUnchanged\` expects.`,
            data: { field: path, expected: normalize(expected), current: normalize(value) },
          });
        }
      }

      const result = await update({ ...rest, req });

      if (ownsTransaction) await commitTransaction(payloadReq);

      return result;
    } catch (error) {
      if (ownsTransaction) await killTransaction(payloadReq);

      throw isWriteConflict(error)
        ? frogbotError('doc.conflict', {
            detail: 'Another save changed this document while the guarded update ran.',
            cause: error,
          })
        : error;
    }
  }) as Update;
}

function valueAt(doc: Record<string, unknown>, path: string): unknown {
  let value: unknown = doc;

  for (const key of path.split('.')) {
    if (value === null || typeof value !== 'object') return undefined;
    value = (value as Record<string, unknown>)[key];
  }

  return value;
}

function fieldsOn(fields: FlattenedField[], path: string): FlattenedField[] {
  const chain: FlattenedField[] = [];
  let level = fields;

  for (const key of path.split('.')) {
    const field = level.find((candidate) => candidate.name === key);

    if (!field) {
      if (/^\d+$/.test(key)) continue;
      break;
    }

    chain.push(field);
    level = 'flattenedFields' in field ? field.flattenedFields : [];
  }

  return chain;
}

async function canRead({
  config,
  path,
  doc,
  req,
}: {
  config: SanitizedCollectionConfig;
  path: string;
  doc: Record<string, unknown>;
  req: PayloadRequest;
}): Promise<boolean> {
  let siblingData: unknown = doc;

  for (const field of fieldsOn(config.flattenedFields, path)) {
    const read = field.access?.read;

    if (field.hidden) return false;
    const sibling =
      siblingData !== null && typeof siblingData === 'object'
        ? (siblingData as Record<string, unknown>)
        : {};

    if (
      read &&
      !(await read({
        collection: config,
        id: doc.id as DocID,
        data: doc,
        doc,
        req,
        siblingData: sibling,
      }))
    ) {
      return false;
    }

    siblingData = sibling[field.name];
  }

  return true;
}

function normalize(value: unknown): unknown {
  if (value === undefined) return null;

  return JSON.parse(JSON.stringify(value)) as unknown;
}

function isWriteConflict(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if ('code' in cause && (cause.code === 112 || cause.code === '40001')) return true;
  }

  return false;
}

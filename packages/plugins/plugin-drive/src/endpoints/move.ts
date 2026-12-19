import type { DocID, Endpoint, FrogBotRequest } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';
import { commitTransaction, initTransaction, killTransaction } from 'payload';

import { canEditFolder } from '../access.js';
import { driveError } from '../errors.js';
import {
  assertAllowed,
  collectionOf,
  type DriveItemDoc,
  type DriveRuntime,
  loadItem,
  parentOf,
  relationId,
  sharingOf,
} from '../runtime.js';
import type { DriveItem, DriveLevel, DriveMovePreview } from '../types.js';
import { asItems, failure, isDocID, readBody, requireUser } from './shared.js';

function target(body: Record<string, unknown>): DocID | null {
  if (body.to === null || body.to === undefined) return null;

  if (!isDocID(body.to)) {
    throw driveError('drive.invalid', '`to` is a folder id, or null for the root.');
  }

  return body.to;
}

function items(body: Record<string, unknown>): DriveItem[] {
  const parsed = asItems(body.items);

  if (!parsed) throw driveError('drive.invalid', '`items` lists 1 to 500 `{ kind, id }`.');

  return parsed;
}

async function contains(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: DocID,
  to: DocID,
): Promise<boolean> {
  const seen = new Set<string>();
  let current: DocID | undefined = to;

  while (current !== undefined && !seen.has(String(current))) {
    if (String(current) === String(folder)) return true;

    seen.add(String(current));

    const doc = await loadItem(runtime, req, { kind: 'folder', id: current });

    current = doc ? parentOf(runtime, doc) : undefined;
  }

  return false;
}

async function readable(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  item: DriveItem,
): Promise<DriveItemDoc> {
  await req.frogbot.findByID({
    collection: collectionOf(runtime, item.kind),
    id: item.id,
    depth: 0,
    overrideAccess: false,
    req,
  });

  const doc = await loadItem(runtime, req, item);

  if (!doc) throw driveError('drive.not-found');

  return doc;
}

type Reach = { people: Map<string, DocID>; everyone: DriveLevel | null };

function higher(a: DriveLevel | null, b: DriveLevel | null): DriveLevel | null {
  return a === 'edit' || b === 'edit' ? 'edit' : (a ?? b);
}

async function ancestors(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  from: DocID | undefined,
  cache: Map<string, DriveItemDoc | undefined>,
): Promise<DriveItemDoc[]> {
  const chain: DriveItemDoc[] = [];
  let current = from;

  while (current !== undefined && !chain.some(({ id }) => String(id) === String(current))) {
    const key = String(current);

    if (!cache.has(key)) {
      cache.set(key, await loadItem(runtime, req, { kind: 'folder', id: current }));
    }

    const doc = cache.get(key);

    if (!doc) break;

    chain.push(doc);
    current = parentOf(runtime, doc);
  }

  return chain;
}

function reach(docs: readonly DriveItemDoc[]): Reach {
  const people = new Map<string, DocID>();
  let everyone: DriveLevel | null = null;

  for (const doc of docs) {
    const { viewers, editors, everyone: general } = sharingOf(doc);
    const owner = relationId(doc.owner);

    for (const id of [...(owner === undefined ? [] : [owner]), ...viewers, ...editors]) {
      people.set(String(id), id);
    }

    everyone = higher(everyone, general);
  }

  return { people, everyone };
}

/**
 * `POST /api/drive/move`: moves `items` into the folder `to` (or the root) in one transaction. Each
 * move needs edit access to the item and to the target, and refuses a folder into its own subtree.
 * It writes only the moved items: what's inside a moved folder follows it.
 */
export function moveEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/move',
    method: 'post',
    handler: async (req) => {
      const payloadReq = toPayloadRequest(req);
      let started = false;

      try {
        requireUser(req);

        const body = await readBody(req);
        const moving = items(body);
        const to = target(body);

        for (const item of moving) {
          if (
            item.kind === 'folder' &&
            to !== null &&
            (await contains(runtime, req, item.id, to))
          ) {
            throw driveError('drive.cycle');
          }
        }

        started = await initTransaction(payloadReq);

        for (const item of moving) {
          await req.frogbot.update({
            collection: collectionOf(runtime, item.kind),
            id: item.id,
            data: { [runtime.folderField]: to },
            depth: 0,
            overrideAccess: false,
            req,
          });
        }

        if (started) await commitTransaction(payloadReq);

        return Response.json({ moved: moving.length });
      } catch (error) {
        if (started) await killTransaction(payloadReq);

        return failure(req, error);
      }
    },
  };
}

/**
 * `POST /api/drive/move-preview`: the people who would gain and lose access if `items` moved to
 * `to`, comparing the sharing of each item and the folders above it now with the item and the
 * folders above the target, and general access before and after. Like the move itself, it needs
 * edit access to the target, and answers 404 for a target the person can't read.
 */
export function movePreviewEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/move-preview',
    method: 'post',
    handler: async (req) => {
      try {
        requireUser(req);

        const body = await readBody(req);
        const moving = items(body);
        const to = target(body);

        if (to !== null) {
          await readable(runtime, req, { kind: 'folder', id: to });

          if (!(await canEditFolder(runtime, req, to))) throw driveError('drive.forbidden');
        }

        const cache = new Map<string, DriveItemDoc | undefined>();
        const above = await ancestors(runtime, req, to ?? undefined, cache);
        const gains = new Map<string, DocID>();
        const loses = new Map<string, DocID>();
        const everyone: DriveMovePreview['everyone'] = { before: null, after: null };

        for (const item of moving) {
          const doc = await readable(runtime, req, item);

          await assertAllowed(runtime, req, item.kind, 'update', [item.id]);

          const from = await ancestors(runtime, req, parentOf(runtime, doc), cache);
          const now = reach([doc, ...from]);
          const next = reach([doc, ...above]);

          for (const [key, id] of next.people) if (!now.people.has(key)) gains.set(key, id);

          for (const [key, id] of now.people) if (!next.people.has(key)) loses.set(key, id);

          everyone.before = higher(everyone.before, now.everyone);
          everyone.after = higher(everyone.after, next.everyone);
        }

        const preview: DriveMovePreview = {
          gains: [...gains.values()],
          loses: [...loses.values()],
          everyone,
        };

        return Response.json(preview);
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

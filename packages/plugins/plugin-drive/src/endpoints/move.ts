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
  itemLists,
  loadItem,
  parentLists,
  parentOf,
} from '../runtime.js';
import type { DriveItem, DriveMovePreview } from '../types.js';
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

/**
 * `POST /api/drive/move`: moves `items` into the folder `to` (or the root) in one transaction. Each
 * move needs edit access to the item and to the target, refuses a folder into its own subtree, and
 * recomputes who can read everything inside a moved folder.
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
 * `POST /api/drive/move-preview`: who would gain and who would lose access if `items` moved to
 * `to`, from the target's and the current parent's lists. Each subject is `user:<id>`,
 * `role:<slug>` or `everyone`. Like the move itself, it needs edit access to the target, and
 * answers 404 for a target the person can't read.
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

        const next = await parentLists(runtime, req, to ?? undefined);
        const gains = new Set<string>();
        const loses = new Set<string>();

        for (const item of moving) {
          const doc = await readable(runtime, req, item);

          await assertAllowed(runtime, req, item.kind, 'update', [item.id]);

          const now = new Set(doc.readers ?? []);
          const after = itemLists({ owner: doc.owner, grants: doc.grants, parent: next }).readers;

          for (const subject of after) if (!now.has(subject)) gains.add(subject);

          for (const subject of now) if (!after.includes(subject)) loses.add(subject);
        }

        const preview: DriveMovePreview = { gains: [...gains].sort(), loses: [...loses].sort() };

        return Response.json(preview);
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

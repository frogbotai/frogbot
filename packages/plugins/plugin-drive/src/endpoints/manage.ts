import type { DocID, Endpoint, FrogBotRequest } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';
import { commitTransaction, initTransaction, killTransaction } from 'payload';

import { canAccess } from '../access.js';
import { RESTORE_CONTEXT_KEY } from '../collections.js';
import { driveError } from '../errors.js';
import { collectionOf, type DriveRuntime, sharingOf } from '../runtime.js';
import type { DriveSharing } from '../types.js';
import { asItem, failure, isDocID, readBody, requireUser } from './shared.js';

const MAX_PEOPLE = 100;

function asPeople(value: unknown): DocID[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_PEOPLE || !value.every(isDocID)) {
    return undefined;
  }

  return [...new Map(value.map((id) => [String(id), id])).values()];
}

function asSharing(body: Record<string, unknown>): DriveSharing | undefined {
  const viewers = asPeople(body.viewers);
  const editors = asPeople(body.editors);
  const { everyone } = body;

  if (!viewers || !editors || (everyone !== null && everyone !== 'view' && everyone !== 'edit')) {
    return undefined;
  }

  const editing = new Set(editors.map(String));

  return { viewers: viewers.filter((id) => !editing.has(String(id))), editors, everyone };
}

async function existing(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  ids: DocID[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();

  const { docs } = await req.frogbot
    .find({
      collection: runtime.usersSlug,
      where: { id: { in: ids } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
      req,
    })
    .catch(() => {
      throw driveError('drive.invalid', '`viewers` and `editors` list people by id.');
    });

  return new Set(docs.map((doc) => String(doc.id)));
}

/**
 * `POST /api/drive/share`: replaces an item's sharing with `viewers` and `editors`, each up to 100
 * people's ids, and `everyone`, `view`, `edit` or `null`. A person in both is an editor, and one
 * who no longer exists is dropped. Needs edit access, and the plugin's `canShare` when set, then
 * refuses an item in the trash. It writes this one item: what's inside a folder follows it without
 * being written.
 */
export function shareEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/share',
    method: 'post',
    handler: async (req) => {
      try {
        requireUser(req);

        const body = await readBody(req);
        const item = asItem(body.item);
        const sharing = asSharing(body);

        if (!item || !sharing) {
          throw driveError(
            'drive.invalid',
            '`item` is `{ kind, id }`, `viewers` and `editors` list up to 100 ids each, and `everyone` is `view`, `edit` or `null`.',
          );
        }

        const collection = collectionOf(runtime, item.kind);

        const current = await req.frogbot.findByID({
          collection,
          id: item.id,
          depth: 0,
          trash: true,
          overrideAccess: false,
          req,
        });

        if (
          !(await canAccess(runtime, req, item, 'edit', { trash: true })) ||
          (runtime.canShare && !(await runtime.canShare({ req, item })))
        ) {
          throw driveError('drive.forbidden');
        }

        if (current.deletedAt) {
          throw driveError('drive.invalid', 'Restore it from the trash first.');
        }

        const known = await existing(runtime, req, [...sharing.viewers, ...sharing.editors]);
        const kept = (ids: DocID[]) => ids.filter((id) => known.has(String(id)));
        const doc = await req.frogbot.update({
          collection,
          id: item.id,
          data: { ...sharing, viewers: kept(sharing.viewers), editors: kept(sharing.editors) },
          depth: 0,
          overrideAccess: false,
          req,
        });

        return Response.json({ item, ...sharingOf(doc) });
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

/**
 * `POST /api/drive/restore-version`: restores file version `version`, but only while
 * `expectedVersion` is still the file's latest version. Otherwise it answers 409 with the
 * `latestVersion`, so a restore never silently replaces someone's newer save.
 */
export function restoreVersionEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/restore-version',
    method: 'post',
    handler: async (req) => {
      const payloadReq = toPayloadRequest(req);
      let started = false;

      try {
        requireUser(req);

        const body = await readBody(req);
        const { id, version, expectedVersion } = body;

        if (!isDocID(id) || !isDocID(version) || !isDocID(expectedVersion)) {
          throw driveError('drive.invalid', '`id`, `version` and `expectedVersion` are ids.');
        }

        started = await initTransaction(payloadReq);
        req.context[RESTORE_CONTEXT_KEY] = true;

        const current = (await req.frogbot.findByID({
          collection: runtime.filesSlug,
          id,
          depth: 0,
          overrideAccess: false,
          req,
        })) as { updatedAt?: string };

        await req.frogbot.db.updateOne({
          collection: runtime.filesSlug,
          id,
          data: { updatedAt: current.updatedAt },
          req: payloadReq,
          returning: false,
        });

        const { docs } = await req.frogbot.findVersions({
          collection: runtime.filesSlug,
          where: { parent: { equals: id } },
          sort: '-updatedAt',
          limit: 1,
          depth: 0,
          overrideAccess: true,
          req,
        });

        const latest = (docs[0] as { id: DocID } | undefined)?.id;

        if (latest !== undefined && String(latest) !== String(expectedVersion)) {
          throw driveError('drive.version-conflict', { data: { latestVersion: latest } });
        }

        const target = await req.frogbot.findVersionByID({
          collection: runtime.filesSlug,
          id: version,
          depth: 0,
          overrideAccess: true,
          req,
        });

        if (String((target as { parent?: unknown }).parent) !== String(id)) {
          throw driveError('drive.not-found');
        }

        const doc = await req.frogbot.restoreVersion({
          collection: runtime.filesSlug,
          id: version,
          depth: 0,
          overrideAccess: false,
          req,
        });

        if (started) await commitTransaction(payloadReq);

        return Response.json({ doc });
      } catch (error) {
        if (started) await killTransaction(payloadReq);

        return failure(req, error);
      } finally {
        delete req.context[RESTORE_CONTEXT_KEY];
      }
    },
  };
}

const MAX_NAME = 200;

/**
 * `POST /api/drive/rename`: renames a file or folder to `name`. Needs edit access. A file's
 * stored bytes and filename stay as they are; only its Drive `name` changes.
 */
export function renameEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/rename',
    method: 'post',
    handler: async (req) => {
      try {
        requireUser(req);

        const body = await readBody(req);
        const item = asItem(body.item);
        const name = typeof body.name === 'string' ? body.name.trim() : '';

        if (!item || !name || name.length > MAX_NAME || /[/\\\0]/.test(name)) {
          throw driveError(
            'drive.invalid',
            '`item` is `{ kind, id }` and `name` is 1 to 200 characters, without slashes.',
          );
        }

        await req.frogbot.findByID({
          collection: collectionOf(runtime, item.kind),
          id: item.id,
          depth: 0,
          overrideAccess: false,
          req,
        });

        await req.frogbot.update({
          collection: collectionOf(runtime, item.kind),
          id: item.id,
          data: item.kind === 'artifact' ? { title: name } : { name },
          depth: 0,
          overrideAccess: false,
          req,
        });

        return Response.json({ item, name });
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

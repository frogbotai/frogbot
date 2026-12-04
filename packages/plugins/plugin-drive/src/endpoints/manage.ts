import type { DocID, Endpoint } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';
import { commitTransaction, initTransaction, killTransaction } from 'payload';

import { driveError } from '../errors.js';
import { subtree, writeEach } from '../recompute.js';
import { collectionOf, type DriveRuntime, requestSubjects } from '../runtime.js';
import type { DriveGrant, DriveItem } from '../types.js';
import { asItem, failure, isDocID, isRecord, readBody, requireUser } from './shared.js';

const MAX_GRANTS = 100;

function asGrants(value: unknown): DriveGrant[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_GRANTS) return undefined;

  const grants: DriveGrant[] = [];

  for (const entry of value) {
    if (!isRecord(entry) || (entry.level !== 'view' && entry.level !== 'edit')) return undefined;

    if (entry.to === 'everyone') grants.push({ to: 'everyone', level: entry.level });
    else if (entry.to === 'role' && typeof entry.role === 'string' && entry.role.length <= 64) {
      grants.push({ to: 'role', role: entry.role, level: entry.level });
    } else if (entry.to === 'user' && isDocID(entry.user)) {
      grants.push({ to: 'user', user: entry.user, level: entry.level });
    } else return undefined;
  }

  return grants;
}

/**
 * `POST /api/drive/share`: replaces an item's grants with `grants`, each `{ to: 'user', user }`,
 * `{ to: 'role', role }` or `{ to: 'everyone' }` with a `level` of `view` or `edit`. Needs edit
 * access, and the plugin's `canShare` when set. Everything inside a folder is recomputed.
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
        const grants = asGrants(body.grants);

        if (!item || !grants) {
          throw driveError(
            'drive.invalid',
            '`item` is `{ kind, id }` and `grants` lists up to 100 `{ to, user | role, level }`.',
          );
        }

        const collection = collectionOf(runtime, item.kind);

        await req.frogbot.findByID({
          collection,
          id: item.id,
          depth: 0,
          overrideAccess: false,
          req,
        });

        if (runtime.canShare && !(await runtime.canShare({ req, item }))) {
          throw driveError('drive.forbidden');
        }

        const doc = await req.frogbot.update({
          collection,
          id: item.id,
          data: { grants },
          depth: 0,
          overrideAccess: false,
          req,
        });

        return Response.json({ item, grants: (doc as { grants?: unknown }).grants ?? [] });
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

/**
 * `POST /api/drive/purge`: `mode: 'trash'` moves a folder and everything inside it to the trash;
 * `mode: 'delete'` deletes them for good, stored files included. Needs edit access to the folder,
 * which reaches everything inside it.
 */
export function purgeEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/purge',
    method: 'post',
    handler: async (req) => {
      const payloadReq = toPayloadRequest(req);
      let started = false;

      try {
        requireUser(req);

        const body = await readBody(req);
        const folder = body.folder;
        const mode = body.mode;

        if (!isDocID(folder) || (mode !== 'trash' && mode !== 'delete')) {
          throw driveError(
            'drive.invalid',
            '`folder` is a folder id and `mode` is trash or delete.',
          );
        }

        started = await initTransaction(payloadReq);

        const root: DriveItem = { kind: 'folder', id: folder };
        const levels = await subtree(runtime, req, folder);
        const count = levels.reduce((sum, level) => sum + level.length, 1);

        if (mode === 'trash') {
          const deletedAt = new Date().toISOString();

          await req.frogbot.update({
            collection: runtime.foldersSlug,
            id: folder,
            data: { deletedAt },
            depth: 0,
            overrideAccess: false,
            req,
          });

          for (const kind of ['folder', 'file'] as const) {
            const ids = levels
              .flat()
              .filter((item) => item.kind === kind)
              .map(({ id }) => id);

            if (ids.length === 0) continue;

            const { docs } = await req.frogbot.find({
              collection: collectionOf(runtime, kind),
              where: { id: { in: ids } },
              select: { deletedAt: true },
              depth: 0,
              pagination: false,
              overrideAccess: true,
              req,
            });

            await writeEach(
              req,
              collectionOf(runtime, kind),
              docs.map((doc) => (doc as { id: DocID }).id),
              { deletedAt },
            );
          }
        } else {
          await assertEditor(runtime, req, root);

          for (const level of [...levels].reverse()) await deleteLevel(runtime, req, level);

          await deleteLevel(runtime, req, [root]);
        }

        if (started) await commitTransaction(payloadReq);

        return Response.json({ mode, count });
      } catch (error) {
        if (started) await killTransaction(payloadReq);

        return failure(req, error);
      }
    },
  };
}

async function assertEditor(
  runtime: DriveRuntime,
  req: Parameters<Endpoint['handler']>[0],
  item: DriveItem,
): Promise<void> {
  const subjects = requestSubjects(runtime, req);
  const { docs } = await req.frogbot.find({
    collection: collectionOf(runtime, item.kind),
    where: { and: [{ id: { equals: item.id } }, { editors: { in: subjects } }] },
    depth: 0,
    limit: 1,
    trash: true,
    overrideAccess: false,
    req,
  });

  if (docs.length === 0) throw driveError('drive.forbidden');
}

async function deleteLevel(
  runtime: DriveRuntime,
  req: Parameters<Endpoint['handler']>[0],
  level: DriveItem[],
): Promise<void> {
  for (const kind of ['file', 'folder'] as const) {
    const ids: DocID[] = level.filter((item) => item.kind === kind).map(({ id }) => id);

    if (ids.length === 0) continue;

    const { errors } = await req.frogbot.delete({
      collection: collectionOf(runtime, kind),
      where: { id: { in: ids } },
      trash: true,
      depth: 0,
      overrideAccess: false,
      req,
    });

    if (errors.length > 0) throw driveError('drive.forbidden');
  }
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

        await req.frogbot.findByID({
          collection: runtime.filesSlug,
          id,
          depth: 0,
          overrideAccess: false,
          req,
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
      }
    },
  };
}

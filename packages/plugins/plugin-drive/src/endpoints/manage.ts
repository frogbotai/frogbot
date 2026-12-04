import type { DocID, Endpoint } from 'frogbot';
import { formatPointer } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';
import { readPieceFile } from 'frogbot/pieces';
import { commitTransaction, initTransaction, killTransaction } from 'payload';

import { RESTORE_CONTEXT_KEY } from '../collections.js';
import { driveError } from '../errors.js';
import { collectionOf, type DriveRuntime } from '../runtime.js';
import type { DriveGrant } from '../types.js';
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

const MAX_RENAME_BYTES = 200 * 1024 * 1024;

/**
 * `POST /api/drive/rename`: renames a file or folder to `name`. Needs edit access. A file is
 * stored again under the new name as a new version, because Payload keeps a stored file's name.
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

        if (item.kind === 'folder') {
          await req.frogbot.update({
            collection: runtime.foldersSlug,
            id: item.id,
            data: { name },
            depth: 0,
            overrideAccess: false,
            req,
          });

          return Response.json({ item, name });
        }

        const file = await readPieceFile(req, 'plugin-drive', {
          id: formatPointer({ role: 'file', id: item.id }),
          overrideAccess: false,
          maxBytes: MAX_RENAME_BYTES,
        });

        if (file.filename === name) return Response.json({ item, name });

        const payloadReq = toPayloadRequest(req);
        const doc = await payloadReq.payload.update({
          collection: runtime.filesSlug,
          id: item.id,
          data: {},
          file: { data: file.data, mimetype: file.mimeType, name, size: file.data.byteLength },
          depth: 0,
          overrideAccess: false,
          req: payloadReq,
        });

        return Response.json({ item, name: (doc as { filename?: unknown }).filename ?? name });
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

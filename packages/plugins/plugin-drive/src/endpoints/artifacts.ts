import type { DocID, Endpoint } from 'frogbot';

import { starterContentForKind } from '../artifacts.js';
import { driveError } from '../errors.js';
import type { DriveRuntime } from '../runtime.js';
import { toDriveEntry } from './browse.js';
import { failure, isDocID, readBody, requireUser } from './shared.js';

const MAX_TITLE = 200;

/**
 * `POST /api/drive/artifacts`: creates a standalone artifact (Document, Page, Slides, or custom
 * kind) directly inside Drive — at the root or in `folder` — without requiring a chat first.
 */
export function createArtifactEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/artifacts',
    method: 'post',
    handler: async (req) => {
      try {
        requireUser(req);

        if (!runtime.artifactsSlug) {
          throw driveError('drive.invalid', 'Artifacts are not enabled in this app.');
        }

        const body = await readBody(req);
        const kindSlug = typeof body.kind === 'string' ? body.kind.trim() : '';
        const kind = runtime.artifactKinds.find((candidate) => candidate.slug === kindSlug);

        if (!kind) {
          throw driveError('drive.invalid', `Unknown artifact kind '${kindSlug}'.`);
        }

        const content = starterContentForKind(kind);

        if (content === undefined) {
          throw driveError('drive.invalid', `Cannot create an empty '${kind.label}' artifact.`);
        }

        const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
        const title = (rawTitle || `Untitled ${kind.label.toLowerCase()}`).slice(0, MAX_TITLE);
        const folder =
          body.folder === null || body.folder === undefined
            ? null
            : isDocID(body.folder)
              ? body.folder
              : undefined;

        if (folder === undefined) {
          throw driveError('drive.invalid', '`folder` is a folder id, or null for the root.');
        }

        const doc = (await req.frogbot.create({
          collection: runtime.artifactsSlug,
          data: {
            kind: kind.slug,
            title,
            content,
            ...(folder !== null ? { [runtime.folderField]: folder } : {}),
          },
          depth: 0,
          overrideAccess: false,
          req,
        })) as Record<string, unknown>;

        return Response.json({ entry: toDriveEntry(runtime, 'artifact', doc) }, { status: 201 });
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

/**
 * `POST /api/drive/artifacts/file`: files an existing artifact into `folder` (or the Drive root
 * when `folder` is `null`) in place, keeping its live link and sharing instead of saving a copy.
 */
export function fileArtifactEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/artifacts/file',
    method: 'post',
    handler: async (req) => {
      try {
        requireUser(req);

        if (!runtime.artifactsSlug) {
          throw driveError('drive.invalid', 'Artifacts are not enabled in this app.');
        }

        const body = await readBody(req);
        const id: DocID | undefined = isDocID(body.id) ? body.id : undefined;
        const folder =
          body.folder === null || body.folder === undefined
            ? null
            : isDocID(body.folder)
              ? body.folder
              : undefined;

        if (id === undefined || folder === undefined) {
          throw driveError(
            'drive.invalid',
            '`id` is an artifact id and `folder` is a folder id or null.',
          );
        }

        await req.frogbot.findByID({
          collection: runtime.artifactsSlug,
          id,
          depth: 0,
          overrideAccess: false,
          req,
        });

        const doc = (await req.frogbot.update({
          collection: runtime.artifactsSlug,
          id,
          data: { [runtime.folderField]: folder },
          depth: 0,
          overrideAccess: false,
          req,
        })) as Record<string, unknown>;

        return Response.json({ entry: toDriveEntry(runtime, 'artifact', doc) });
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

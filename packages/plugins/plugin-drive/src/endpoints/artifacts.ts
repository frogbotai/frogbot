import type { Endpoint } from 'frogbot';

import { extractArtifactPreview, starterContentForKind } from '../artifacts.js';
import { toDriveEntry } from '../entry.js';
import { driveError } from '../errors.js';
import { collectionOf, type DriveRuntime } from '../runtime.js';
import type { DriveEntry } from '../types.js';
import { driveEndpoint, folderTarget } from './shared.js';

const MAX_TITLE = 200;

/**
 * `POST /api/drive/artifacts`: creates a standalone artifact (Document, Page, Slides, or custom
 * kind) directly inside Drive — at the root or in `folder` — without requiring a chat first.
 */
export function createArtifactEndpoint(runtime: DriveRuntime): Endpoint {
  return driveEndpoint({
    path: '/drive/artifacts',
    run: async (req, body) => {
      const collection = collectionOf(runtime, 'artifact');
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
      const folder = folderTarget(body.folder, 'folder');

      const doc = (await req.frogbot.create({
        collection,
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

      const entry: DriveEntry = {
        ...toDriveEntry('artifact', doc, runtime.folderField),
        preview: extractArtifactPreview(kind.slug, doc.content),
      };

      return Response.json({ entry }, { status: 201 });
    },
  });
}

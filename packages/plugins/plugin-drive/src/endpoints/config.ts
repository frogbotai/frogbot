import type { Endpoint } from 'frogbot';

import { describeArtifactKinds } from '../artifacts.js';
import type { DriveRuntime } from '../runtime.js';
import type { DriveClientConfig } from '../types.js';
import { failure, requireUser } from './shared.js';

/**
 * `GET /api/drive/config`: what a Drive client needs to write through the collections' own REST
 * routes: their slugs, the parent folder field, the signed-in person's id, and registered artifact
 * kinds when chat artifacts are adopted into Drive.
 */
export function configEndpoint(runtime: DriveRuntime): Endpoint {
  return {
    path: '/drive/config',
    method: 'get',
    handler: (req) => {
      try {
        requireUser(req);

        const result: DriveClientConfig = {
          filesSlug: runtime.filesSlug,
          foldersSlug: runtime.foldersSlug,
          folderField: runtime.folderField,
          usersSlug: runtime.usersSlug,
          user: (req.user as { id: string | number }).id,
          ...(runtime.artifactsSlug
            ? {
                artifactsSlug: runtime.artifactsSlug,
                artifactKinds: describeArtifactKinds(runtime),
              }
            : {}),
        };

        return Response.json(result);
      } catch (error) {
        return failure(req, error);
      }
    },
  };
}

import type { CollectionConfig, FrogBotConfig, FrogBotRequest } from 'frogbot';
import { definePlugin } from 'frogbot';

import { pendingCollection, withDrive } from './collections.js';
import { browseEndpoint } from './endpoints/browse.js';
import { purgeEndpoint, restoreVersionEndpoint, shareEndpoint } from './endpoints/manage.js';
import { moveEndpoint, movePreviewEndpoint } from './endpoints/move.js';
import { runBackfill, runRecompute } from './recompute.js';
import {
  BACKFILL_TASK,
  type DriveRuntime,
  PENDING_SLUG,
  RECOMPUTE_TASK,
  TEXT_TASK,
} from './runtime.js';
import { runText } from './text.js';
import type { DrivePluginOptions } from './types.js';

export { driveError } from './errors.js';
export { extractText } from './text.js';
export type {
  DriveBrowseResult,
  DriveCanShare,
  DriveEntry,
  DriveGrant,
  DriveGrantTarget,
  DriveItem,
  DriveItemKind,
  DriveLevel,
  DriveMovePreview,
  DrivePluginOptions,
} from './types.js';

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-drive': DrivePluginOptions;
  }
}

const DEFAULT_RECOMPUTE_LIMIT = 200;

type JobTask = NonNullable<NonNullable<FrogBotConfig['jobs']>['tasks']>[number];

function defaultRoles(req: FrogBotRequest): string[] {
  const roles = (req.user as { roles?: unknown } | null | undefined)?.roles;

  return Array.isArray(roles)
    ? roles.filter((role): role is string => typeof role === 'string')
    : [];
}

function foldersCollection(slug: string): CollectionConfig {
  return {
    slug,
    folders: true,
    trash: true,
    admin: { useAsTitle: 'name' },
    fields: [{ name: 'name', type: 'text', required: true }],
  };
}

const drive = definePlugin<DrivePluginOptions | undefined>({
  slug: 'plugin-drive',
  order: 300,
  plugin: ({ config, options = {}, plugins }) => {
    if (config.collections.some(({ slug }) => slug === PENDING_SLUG)) {
      throw new Error(`[plugin-drive] Collection slug '${PENDING_SLUG}' already exists.`);
    }

    const marked = config.collections.filter((collection) => collection.file === true);

    if (marked.length > 1) {
      throw new Error('[plugin-drive] Mark exactly one collection `file: true`.');
    }

    const existingFiles = marked[0];
    const existingFolders = config.collections.find((collection) => collection.folders === true);
    const filesSlug = existingFiles?.slug ?? 'files';
    const foldersSlug = existingFolders?.slug ?? 'folders';

    for (const slug of [
      existingFiles ? undefined : filesSlug,
      existingFolders ? undefined : foldersSlug,
    ]) {
      if (slug && config.collections.some((collection) => collection.slug === slug)) {
        throw new Error(
          `[plugin-drive] Collection '${slug}' exists but isn't marked for Drive. Mark it, or rename it.`,
        );
      }
    }

    const rolesOptions = plugins['plugin-roles']?.options as
      { resolveRoles?: (req: FrogBotRequest) => string[] } | undefined;

    const usersSlug = typeof config.admin?.user === 'string' ? config.admin.user : 'users';

    const runtime: DriveRuntime = {
      filesSlug,
      foldersSlug,
      folderField: `_h_${foldersSlug}`,
      usersSlug,
      userTitle: config.collections.find((collection) => collection.slug === usersSlug)?.admin
        ?.useAsTitle,
      resolveRoles: rolesOptions?.resolveRoles ?? defaultRoles,
      canShare: options.canShare,
      recomputeLimit: options.recomputeLimit ?? DEFAULT_RECOMPUTE_LIMIT,
      access: {},
    };

    const files: CollectionConfig = existingFiles ?? {
      slug: filesSlug,
      file: true,
      upload: true,
      fields: [],
    };

    const folders = existingFolders ?? foldersCollection(foldersSlug);

    const collections = [
      ...config.collections.map((collection) => {
        if (collection === existingFiles) return withDrive(runtime, files, 'file');

        if (collection === existingFolders) return withDrive(runtime, folders, 'folder');

        return collection;
      }),
      ...(existingFolders ? [] : [withDrive(runtime, folders, 'folder')]),
      ...(existingFiles ? [] : [withDrive(runtime, files, 'file')]),
      pendingCollection(),
    ];

    const tasks: JobTask[] = [
      {
        slug: RECOMPUTE_TASK,
        retries: 3,
        inputSchema: [{ name: 'folder', type: 'text', required: true }],
        handler: async ({ input, req }) => {
          await runRecompute(runtime, req, String((input as { folder: unknown }).folder));

          return { output: {} };
        },
      },
      {
        slug: BACKFILL_TASK,
        inputSchema: [{ name: 'owner', type: 'text' }],
        handler: async ({ input, req }) => {
          const owner = (input as { owner?: unknown } | undefined)?.owner;

          await runBackfill(runtime, req, typeof owner === 'string' && owner ? owner : undefined);

          return { output: {} };
        },
      },
      {
        slug: TEXT_TASK,
        inputSchema: [{ name: 'id', type: 'json', required: true }],
        handler: async ({ input, req }) => {
          await runText(runtime, req, (input as { id: string | number }).id);

          return { output: {} };
        },
      },
    ];

    return {
      ...config,
      collections,
      endpoints: [
        ...(config.endpoints ?? []),
        browseEndpoint(runtime),
        moveEndpoint(runtime),
        movePreviewEndpoint(runtime),
        purgeEndpoint(runtime),
        shareEndpoint(runtime),
        restoreVersionEndpoint(runtime),
      ],
      jobs: {
        ...config.jobs,
        tasks: [...(config.jobs?.tasks ?? []), ...tasks],
      },
    };
  },
});

/**
 * Drive for the app's files: adopts the `file: true` collection (or adds `files`) and its folders,
 * and adds owners, sharing that flows down from folders, file versions, a sha256 per upload and
 * extracted text for search. Its rules are ANDed with the collections' own `access`.
 */
export const drivePlugin = drive;

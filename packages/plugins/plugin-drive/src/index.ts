import type { CollectionConfig, FrogBotConfig, FrogBotRequest } from 'frogbot';
import { defaultNavItems, definePlugin, FROGBOT_QUEUE } from 'frogbot';

import { pendingCollection, withDrive } from './collections.js';
import { browseEndpoint } from './endpoints/browse.js';
import { configEndpoint } from './endpoints/config.js';
import { renameEndpoint, restoreVersionEndpoint, shareEndpoint } from './endpoints/manage.js';
import { moveEndpoint, movePreviewEndpoint } from './endpoints/move.js';
import { markEndpoint, marksCollection } from './marks.js';
import { runBackfill, runRecompute } from './recompute.js';
import {
  BACKFILL_TASK,
  type DriveRuntime,
  MARKS_SLUG,
  PENDING_SLUG,
  PURGE_TASK,
  RECOMPUTE_TASK,
  TEXT_TASK,
} from './runtime.js';
import { runText } from './text.js';
import { driveTools } from './tools.js';
import { purgeEndpoint, purgeExpired, restoreEndpoint } from './trash.js';
import type { DrivePluginOptions } from './types.js';

export { driveError } from './errors.js';
export { extractText } from './text.js';
export { READ_CHARS } from './tools.js';
export { TRASH_DAYS } from './trash.js';
export type {
  DriveBrowseResult,
  DriveCanShare,
  DriveClientConfig,
  DriveEntry,
  DriveGrant,
  DriveGrantTarget,
  DriveItem,
  DriveItemKind,
  DriveLevel,
  DriveMovePreview,
  DrivePluginOptions,
  DriveView,
} from './types.js';

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-drive': DrivePluginOptions;
  }
}

const DEFAULT_RECOMPUTE_LIMIT = 200;

const DRIVE_PATH = '/drive';

const DRIVE_VIEW = '@frogbotai/plugin-drive/rsc#DriveView';

const CHAT_PROVIDER = '@frogbotai/plugin-drive/client#DriveChatProvider';

type JobTask = NonNullable<NonNullable<FrogBotConfig['jobs']>['tasks']>[number];

type AdminComponents = NonNullable<NonNullable<FrogBotConfig['admin']>['components']>;

type NavItems = NonNullable<AdminComponents['navItems']>;

function withDriveLink(navItems: NavItems | undefined, path: string, label: string): NavItems {
  const link = { label, path, icon: 'folder' };

  if (typeof navItems === 'function') {
    return async (args) => [...(await navItems(args)), link];
  }

  return [...(navItems ?? defaultNavItems), link];
}

function adminPath(adminRoute: string, path: string): string {
  return `${adminRoute.replace(/\/$/, '')}${path}`;
}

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

    if (config.collections.some(({ slug }) => slug === MARKS_SLUG)) {
      throw new Error(`[plugin-drive] Collection slug '${MARKS_SLUG}' already exists.`);
    }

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
      searchIndex: Object.keys(existingFiles?.search ?? {})[0],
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
      marksCollection(runtime),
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
      {
        slug: PURGE_TASK,
        schedule: [{ cron: options.purgeCron ?? '17 3 * * *', queue: FROGBOT_QUEUE }],
        handler: async ({ req }) => {
          await purgeExpired(runtime, req);

          return { output: {} };
        },
      },
    ];

    const adminRoute = config.routes?.admin ?? '/';
    const admin = options.admin === false ? undefined : (config.admin ?? {});

    return {
      ...config,
      collections,
      ...(admin
        ? {
            admin: {
              ...admin,
              components: {
                ...admin.components,
                navItems: withDriveLink(
                  admin.components?.navItems,
                  adminPath(adminRoute, DRIVE_PATH),
                  'Drive',
                ),
                providers: [
                  ...(admin.components?.providers ?? []),
                  { path: CHAT_PROVIDER, clientProps: { apiRoute: config.routes?.api ?? '/api' } },
                ],
                views: {
                  ...admin.components?.views,
                  drive: {
                    Component: DRIVE_VIEW,
                    exact: false,
                    path: DRIVE_PATH,
                    meta: { title: 'Drive' },
                  },
                },
              },
            },
          }
        : {}),
      tools: [...(config.tools ?? []), ...(options.tools === false ? [] : driveTools(runtime))],
      endpoints: [
        ...(config.endpoints ?? []),
        configEndpoint(runtime),
        browseEndpoint(runtime),
        markEndpoint(runtime),
        moveEndpoint(runtime),
        movePreviewEndpoint(runtime),
        purgeEndpoint(runtime),
        renameEndpoint(runtime),
        restoreEndpoint(runtime),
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
 * extracted text for search. Its rules are ANDed with the collections' own `access`. It adds a
 * Drive page to the admin, Save to Drive and `@` Drive files to the admin chat, the
 * `drive_search`, `drive_read` and `drive_save` tools, and a daily job that empties the trash of
 * items trashed over 30 days ago.
 */
export const drivePlugin = drive;

import type {
  CollectionConfig,
  FrogBotConfig,
  NavItem,
  NavItemsFunction,
  OnInit,
  TaskConfig,
} from 'frogbot';
import {
  createFolderField,
  defaultNavItems,
  definePlugin,
  formatAdminURL,
  FROGBOT_QUEUE,
  resolveUserSlug,
} from 'frogbot';

import { adoptKey, queueAdopt, runAdopt } from './adopt.js';
import { withDrive } from './collections.js';
import { withDriveArtifacts } from './driveArtifacts.js';
import { createArtifactEndpoint } from './endpoints/artifacts.js';
import { browseEndpoint } from './endpoints/browse.js';
import { configEndpoint } from './endpoints/config.js';
import { renameEndpoint, restoreVersionEndpoint, shareEndpoint } from './endpoints/manage.js';
import { moveEndpoint, movePreviewEndpoint } from './endpoints/move.js';
import { markEndpoint, marksCollection } from './marks.js';
import { withoutTextInResponses } from './responses.js';
import {
  ADOPT_TASK,
  CUSTOM_KEY,
  type DriveRuntime,
  MARKS_SLUG,
  PURGE_TASK,
  TEXT_TASK,
} from './runtime.js';
import { runText } from './text.js';
import { purgeEndpoint, purgeExpired, restoreEndpoint } from './trash.js';
import type { DrivePluginOptions } from './types.js';

export { driveTools } from './tools.js';
export type {
  DriveArtifactKindInfo,
  DriveArtifactPreview,
  DriveBrowseResult,
  DriveCanShare,
  DriveClientConfig,
  DriveEntry,
  DriveItem,
  DriveItemKind,
  DriveLevel,
  DriveMovePreview,
  DrivePluginOptions,
  DriveSharing,
  DriveTypeFilter,
  DriveUserHasAccessToAll,
  DriveView,
} from './types.js';

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-drive': DrivePluginOptions;
  }
}

const DRIVE_PATH = '/drive';

const DRIVE_VIEW = '@frogbotai/plugin-drive/rsc#DriveView';

const CHAT_PROVIDER = '@frogbotai/plugin-drive/client#DriveChatProvider';

function withDriveLink(
  navItems: NavItem[] | NavItemsFunction | undefined,
  path: string,
  label: string,
): NavItem[] | NavItemsFunction {
  const link = { label, path, icon: 'folder' };

  if (typeof navItems === 'function') {
    return async (args) => [...(await navItems(args)), link];
  }

  return [...(navItems ?? defaultNavItems), link];
}

function onInitList(config: FrogBotConfig): OnInit[] {
  if (config.onInit === undefined) return [];

  return Array.isArray(config.onInit) ? config.onInit : [config.onInit];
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

/**
 * Drive for the app's files: adopts the `file: true` collection (or adds `files`) and its folders,
 * and adds owners, sharing with viewers, editors and everyone signed in that flows down from
 * folders, file versions, a sha256 per upload and extracted text for search. Its rules are ANDed
 * with the collections' own `access`. It adds a Drive page to the admin, Save to Drive and `@`
 * Drive files to the admin chat, a daily job that empties the trash of items trashed over 30 days
 * ago, and a job on its first start that gives items saved before Drive an owner and a name. List
 * `driveTools` in `tools` to let agents search, read and save files.
 */
export const drivePlugin = definePlugin<DrivePluginOptions | undefined>({
  slug: 'plugin-drive',
  order: 300,
  plugin: ({ config, options = {} }) => {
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

    const usersSlug = resolveUserSlug(config);

    const runtime: DriveRuntime = {
      filesSlug,
      foldersSlug,
      artifactKinds: [],
      hideFilesCollection: options.hideFilesCollection ?? options.admin !== false,
      folderField: createFolderField({ relationTo: foldersSlug }).name,
      usersSlug,
      userTitle: config.collections.find((collection) => collection.slug === usersSlug)?.admin
        ?.useAsTitle,
      canShare: options.canShare,
      userHasAccessToAll: options.userHasAccessToAll,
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
      marksCollection(runtime, options.markOverrides ?? {}),
    ].map((collection) =>
      files.select || files.defaultPopulate
        ? collection
        : withoutTextInResponses(filesSlug, collection),
    );

    const tasks: TaskConfig[] = [
      {
        slug: TEXT_TASK,
        inputSchema: [{ name: 'id', type: 'json', required: true }],
        handler: async ({ input, req }) => {
          await runText(runtime, req, (input as { id: string | number }).id);

          return { output: {} };
        },
      },
      {
        slug: ADOPT_TASK,
        inputSchema: [
          { name: 'collection', type: 'text', required: true },
          { name: 'owned', type: 'number' },
          { name: 'toFirstUser', type: 'number' },
          { name: 'named', type: 'number' },
        ],
        concurrency: {
          key: ({ input }) => adoptKey((input as { collection: string }).collection),
          supersedes: true,
        },
        handler: async ({ input, req }) => {
          await runAdopt(runtime, req, input as { collection: string });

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

    const nextConfig: FrogBotConfig = {
      ...config,
      collections,
      onInit: [...onInitList(config), (frogbot) => queueAdopt(runtime, frogbot)],
      ...(admin
        ? {
            admin: {
              ...admin,
              components: {
                ...admin.components,
                navItems: withDriveLink(
                  admin.components?.navItems,
                  formatAdminURL({ adminRoute, path: DRIVE_PATH }),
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
      custom: { ...config.custom, [CUSTOM_KEY]: runtime },
      endpoints: [
        ...(config.endpoints ?? []),
        configEndpoint(runtime),
        browseEndpoint(runtime),
        createArtifactEndpoint(runtime),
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

    return withDriveArtifacts(nextConfig, runtime);
  },
});

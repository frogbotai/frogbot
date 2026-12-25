import { readFileSync } from 'node:fs';

import { importExportPlugin as payloadImportExportPlugin } from '@payloadcms/plugin-import-export';
import type {
  ExportAfterHook,
  ExportBeforeHook,
  ImportAfterHook,
  ImportBeforeHook,
  ImportExportPluginConfig,
  Limit,
} from '@payloadcms/plugin-import-export/types';
import {
  type CollectionConfig,
  definePlugin,
  type Endpoint,
  type FrogBotConfig,
  type FrogBotRequest,
  isolateObjectProperty,
  type TaskConfig,
} from 'frogbot';
import {
  attachRegisteredFrogBot,
  ConfigIssueError,
  fromPayloadConfig,
  mapComponentPaths,
  toPayloadCollectionConfig,
  wrapPayloadPlugin,
} from 'frogbot/internal';
import type {
  CollectionAfterChangeHook as PayloadAfterChangeHook,
  CollectionBeforeOperationHook as PayloadBeforeOperationHook,
  CollectionConfig as PayloadCollectionConfig,
  Config as PayloadConfig,
  PayloadRequest,
} from 'payload';

import { columnMapFields } from './columns/columnMap.js';
import { createColumnRewrite, importErrorKey, type ImportRowsHook } from './columns/rewrite.js';
import { importColumnsEndpoint } from './endpoints/importColumns.js';
import { suggestColumnsEndpoint } from './endpoints/suggestColumns.js';
import { withExportFixes, withExportTaskDrafts } from './export.js';
import { ImportLookupError } from './relationships.js';

export type { ImportColumn, ImportColumnMap } from './columns/columnMap.js';
export type { ImportRowsArgs, ImportRowsHook } from './columns/rewrite.js';
export type { ImportMatchByOption, ImportTarget } from './columns/suggest.js';
export type { ImportColumnsResponse } from './endpoints/importColumns.js';
export type { SuggestColumnsResponse } from './endpoints/suggestColumns.js';
export type { RelationshipID, ResolveRelationshipArgs } from './relationships.js';
export { ImportLookupError, resolveRelationship } from './relationships.js';

/** Returns the import or export collection to use, given the one the plugin built. */
export type ImportExportCollectionOverride = (args: {
  collection: CollectionConfig;
}) => CollectionConfig | Promise<CollectionConfig>;

/** A cap on the documents one import or export handles: a number, or a function of the request. */
export type ImportExportLimit =
  number | ((args: { req: FrogBotRequest }) => number | Promise<number>);

/** One of the plugin's batch hooks, getting FrogBot's request. */
export type ImportExportHook<Hook> = Hook extends (args: infer Args) => infer Result
  ? (args: Omit<Args, 'req'> & { req: FrogBotRequest }) => Result
  : never;

type PayloadPluginCollection = NonNullable<ImportExportPluginConfig['collections']>[number];

type WithFrogBot<T, Hooks> = T extends object
  ? Omit<T, 'hooks' | 'limit' | 'overrideCollection'> & {
      hooks?: Hooks;
      limit?: ImportExportLimit;
      overrideCollection?: ImportExportCollectionOverride;
    }
  : T;

/** A collection the plugin imports into or exports from. */
export type ImportExportCollection = Omit<PayloadPluginCollection, 'export' | 'import'> & {
  export?: WithFrogBot<
    PayloadPluginCollection['export'],
    { after?: ImportExportHook<ExportAfterHook>; before?: ImportExportHook<ExportBeforeHook> }
  >;
  import?: WithFrogBot<
    PayloadPluginCollection['import'],
    { after?: ImportExportHook<ImportAfterHook>; before?: ImportRowsHook }
  >;
};

export type ImportExportPluginOptions = Omit<
  ImportExportPluginConfig,
  | 'collections'
  | 'exportLimit'
  | 'importLimit'
  | 'overrideExportCollection'
  | 'overrideImportCollection'
> & {
  collections: ImportExportCollection[];
  exportLimit?: ImportExportLimit;
  importLimit?: ImportExportLimit;
  overrideExportCollection?: ImportExportCollectionOverride;
  overrideImportCollection?: ImportExportCollectionOverride;
};

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-import-export': ImportExportPluginOptions;
  }
}

type PayloadCollectionOverride = NonNullable<ImportExportPluginConfig['overrideImportCollection']>;

type QueueHookKind = 'export' | 'import';

const queueHooks: Record<QueueHookKind, { count: number; index: number }> = {
  export: { count: 1, index: 0 },
  import: { count: 2, index: 1 },
};

export const importExportPlugin = definePlugin<ImportExportPluginOptions>({
  slug: 'plugin-import-export',
  plugin: async ({ config, options }) => {
    const imports = importExtras(config, (options.collections?.length ?? 0) > 0);

    const { collections, exportLimit, importLimit, ...shared } = options;

    const pluginOptions: ImportExportPluginConfig = {
      ...shared,
      ...(exportLimit === undefined ? {} : { exportLimit: payloadLimit(exportLimit) }),
      ...(importLimit === undefined ? {} : { importLimit: payloadLimit(importLimit) }),
      overrideExportCollection: queueWithRequest({
        kind: 'export',
        path: 'overrideExportCollection',
        override: options.overrideExportCollection,
      }),
      overrideImportCollection: queueWithRequest({
        kind: 'import',
        path: 'overrideImportCollection',
        override: options.overrideImportCollection,
        imports,
      }),
      collections: collections?.map((collection) => withCollectionQueues(collection, imports)),
    };

    const payloadPlugin = payloadImportExportPlugin(pluginOptions);

    const built = await wrapPayloadPlugin(async (payloadConfig) => {
      const appCollections = new Set(payloadConfig.collections?.map(({ slug }) => slug));

      const result = mapComponentPaths(await payloadPlugin(payloadConfig), toFrogBotPath);

      return withRowRewrites(withoutDocumentLayout(result, appCollections));
    })(config);

    return withTaskFixes(built);
  },
});

const importTaskSlug = 'createCollectionImport';

const exportTaskSlug = 'createCollectionExport';

const previewFieldName = 'preview';

const pluginKey = 'plugin-import-export';

type ImportTaskInput = { userCollection?: string; userID?: number | string };

function withRowRewrites(config: PayloadConfig): PayloadConfig {
  return { ...config, collections: config.collections?.map(withRowRewrite) };
}

function withTaskFixes(config: FrogBotConfig): FrogBotConfig {
  return {
    ...config,
    jobs: config.jobs && {
      ...config.jobs,
      tasks: config.jobs.tasks?.map((task) => {
        if (task.slug === importTaskSlug) return withImportUser(task);

        return task.slug === exportTaskSlug ? withExportTaskDrafts(task) : task;
      }),
    },
  };
}

function withoutDocumentLayout(config: PayloadConfig, appCollections: Set<string>): PayloadConfig {
  return {
    ...config,
    collections: config.collections?.map((collection) => {
      if (appCollections.has(collection.slug) || !collection.admin) return collection;

      const { defaultDocumentLayout: _layout, ...admin } = collection.admin;

      return { ...collection, admin };
    }),
  };
}

function withRowRewrite(collection: PayloadCollectionConfig): PayloadCollectionConfig {
  const custom: { importHooks?: { before?: ImportBeforeHook } } | undefined =
    collection.custom?.[pluginKey];

  if (!custom) return collection;

  const rewrite = createColumnRewrite(collection.slug);
  const appBefore = custom.importHooks?.before;

  const before: ImportBeforeHook = async (args) => {
    const data = await withFrogBotRequest<ImportBeforeHook>(rewrite)(args);

    return appBefore ? appBefore({ ...args, data }) : data;
  };

  return {
    ...collection,
    custom: {
      ...collection.custom,
      [pluginKey]: { ...custom, importHooks: { ...custom.importHooks, before } },
    },
    hooks: {
      ...collection.hooks,
      beforeOperation: [rejectImportError, ...(collection.hooks?.beforeOperation ?? [])],
    },
  };
}

const rejectImportError: PayloadBeforeOperationHook = ({ args, operation }) => {
  if (operation !== 'create' && operation !== 'update') return;

  const message = (args as { data?: Record<string, unknown> }).data?.[importErrorKey];

  if (typeof message === 'string') throw new ImportLookupError(message);
};

function withImportUser(task: TaskConfig): TaskConfig {
  const { handler } = task;

  if (typeof handler !== 'function') return task;

  const withUser: typeof handler = async (args) =>
    handler({ ...args, req: await asImportUser(args.req, args.input as ImportTaskInput) });

  return { ...task, handler: withUser };
}

async function asImportUser(
  req: FrogBotRequest,
  { userCollection, userID }: ImportTaskInput,
): Promise<FrogBotRequest> {
  if (!userCollection || !userID) return req;

  if (req.user?.collection === userCollection && req.user.id === userID) return req;

  const user = await req.frogbot.findByID({
    collection: userCollection,
    id: userID,
    depth: 0,
    overrideAccess: true,
    req,
  });

  const withUser = isolateObjectProperty(req, 'user');

  withUser.user = { ...user, collection: userCollection } as FrogBotRequest['user'];

  return withUser;
}

const payloadSpecifier = '@payloadcms/plugin-import-export/rsc';

function toFrogBotPath(path: string): string {
  return path === payloadSpecifier || path.startsWith(`${payloadSpecifier}#`)
    ? `@frogbotai/plugin-import-export/rsc${path.slice(payloadSpecifier.length)}`
    : path;
}

function withCollectionQueues(
  collection: ImportExportCollection,
  imports: ImportExtras,
): PayloadPluginCollection {
  const { export: exportConfig, import: importConfig, ...rest } = collection;

  return {
    ...rest,
    export:
      typeof exportConfig === 'object'
        ? {
            ...exportConfig,
            hooks: exportConfig.hooks && {
              after:
                exportConfig.hooks.after &&
                withFrogBotRequest<ExportAfterHook>(exportConfig.hooks.after),
              before:
                exportConfig.hooks.before &&
                withFrogBotRequest<ExportBeforeHook>(exportConfig.hooks.before),
            },
            limit: exportConfig.limit === undefined ? undefined : payloadLimit(exportConfig.limit),
            overrideCollection:
              exportConfig.overrideCollection &&
              queueWithRequest({
                kind: 'export',
                path: `collections.${collection.slug}.export.overrideCollection`,
                override: exportConfig.overrideCollection,
              }),
          }
        : exportConfig,
    import:
      typeof importConfig === 'object'
        ? {
            ...importConfig,
            hooks: importConfig.hooks && {
              after:
                importConfig.hooks.after &&
                withFrogBotRequest<ImportAfterHook>(importConfig.hooks.after),
              before:
                importConfig.hooks.before &&
                withFrogBotRequest<ImportBeforeHook>(importConfig.hooks.before),
            },
            limit: importConfig.limit === undefined ? undefined : payloadLimit(importConfig.limit),
            overrideCollection:
              importConfig.overrideCollection &&
              queueWithRequest({
                kind: 'import',
                path: `collections.${collection.slug}.import.overrideCollection`,
                override: importConfig.overrideCollection,
                imports,
              }),
          }
        : importConfig,
  };
}

function withFrogBotRequest<Hook extends (args: never) => unknown>(
  fn: ImportExportHook<Hook>,
): Hook;
function withFrogBotRequest(fn: (args: { req: FrogBotRequest }) => unknown): unknown {
  return (args: { req: PayloadRequest }) => fn({ ...args, req: attachRegisteredFrogBot(args.req) });
}

function payloadLimit(limit: ImportExportLimit): Limit {
  return typeof limit === 'number' ? limit : withFrogBotRequest<Exclude<Limit, number>>(limit);
}

type ImportExtras = { ai: boolean; endpoints: Endpoint[] };

function importExtras(config: FrogBotConfig, listCollections: boolean): ImportExtras {
  const ai = Boolean(config.ai?.smallModel ?? config.ai?.defaultModel);
  const columns = importColumnsEndpoint({ listCollections });

  return {
    ai,
    endpoints: ai ? [columns, suggestColumnsEndpoint({ listCollections })] : [columns],
  };
}

type QueueWithRequestProps = {
  kind: QueueHookKind;
  path: string;
  override?: ImportExportCollectionOverride;
  imports?: ImportExtras;
};

function queueWithRequest({
  kind,
  path,
  override,
  imports,
}: QueueWithRequestProps): PayloadCollectionOverride {
  return async ({ collection }) => {
    const afterChange = collection.hooks?.afterChange ?? [];
    const { count, index } = queueHooks[kind];

    if (afterChange.length !== count) {
      const option = path.split('.').at(-1);

      throw new ConfigIssueError({
        code: 'IMPORT_EXPORT_HOOKS',
        path: `plugins.importExport.${path}`,
        message: [
          `[plugin-import-export] Expected ${count} afterChange hooks on the ${kind} collection '${collection.slug}', found ${afterChange.length}.`,
          `Your ${option} runs after this check, so it isn't the cause: add your own hooks to the collection it returns.`,
          `The engine this plugin wraps, @payloadcms/plugin-import-export, is installed at a different version than it supports (${supportedPayloadVersion()}): remove any override of it and reinstall @frogbotai/plugin-import-export.`,
        ].join(' '),
      });
    }

    const queueHook = afterChange[index];

    const withRequest: PayloadAfterChangeHook = (args) =>
      queueHook({ ...args, req: withQueueRequest(args.req) });

    const queued = toFrogBotCollection({
      ...collection,
      hooks: {
        ...collection.hooks,
        afterChange: afterChange.map((hook, position) => (position === index ? withRequest : hook)),
      },
    });

    const extended = {
      ...queued,
      fields: imports ? withColumnMapFields(queued.fields, imports.ai) : queued.fields,
      endpoints: withEndpoints(queued.endpoints, imports?.endpoints ?? []),
    };

    const fixed = kind === 'export' ? withExportFixes(extended) : extended;

    return toPayloadCollectionConfig(override ? await override({ collection: fixed }) : fixed);
  };
}

function toFrogBotCollection(collection: PayloadCollectionConfig): CollectionConfig {
  const [converted] = fromPayloadConfig({ collections: [collection] } as PayloadConfig).collections;

  return converted;
}

function withColumnMapFields(
  fields: CollectionConfig['fields'],
  ai: boolean,
): CollectionConfig['fields'] {
  const names = new Set(fields.map((field) => ('name' in field ? field.name : undefined)));

  const added = columnMapFields({ ai }).filter(
    (field) => !names.has((field as { name: string }).name),
  );

  const preview = fields.findIndex((field) => 'name' in field && field.name === previewFieldName);

  return preview === -1
    ? [...fields, ...added]
    : [...fields.slice(0, preview), ...added, ...fields.slice(preview)];
}

function withEndpoints(
  current: CollectionConfig['endpoints'],
  added: Endpoint[],
): CollectionConfig['endpoints'] {
  if (added.length === 0) return current;

  const paths = new Set((current ?? []).map(({ path }) => path));

  return [...(current ?? []), ...added.filter(({ path }) => !paths.has(path))];
}

function withQueueRequest(req: PayloadRequest): PayloadRequest {
  const { payload } = req;

  const queue = ((args) => payload.jobs.queue({ ...args, req })) as typeof payload.jobs.queue;

  return replace(req, 'payload', replace(payload, 'jobs', replace(payload.jobs, 'queue', queue)));
}

function replace<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): T {
  return new Proxy(target, {
    get: (object, property) => {
      if (property === key) return value;

      const found: unknown = Reflect.get(object, property);

      return typeof found === 'function' ? found.bind(object) : found;
    },
  });
}

function supportedPayloadVersion(): string {
  const payloadPlugin = '@payloadcms/plugin-import-export';

  try {
    const own = readPackage(new URL('../package.json', import.meta.url));
    const pinned = own.dependencies?.[payloadPlugin];

    if (pinned && /^\d/.test(pinned)) return pinned;

    return (
      readPackage(new URL('../package.json', import.meta.resolve(payloadPlugin))).version ?? ''
    );
  } catch {
    return 'see its package.json';
  }
}

function readPackage(url: URL): { version?: string; dependencies?: Record<string, string> } {
  return JSON.parse(readFileSync(url, 'utf8')) as ReturnType<typeof readPackage>;
}

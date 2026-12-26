import {
  addDataAndFileToRequest,
  type CollectionBeforeOperationHook,
  type CollectionConfig,
  type Endpoint,
  executeAccess,
  frogbotError,
  type FrogBotRequest,
  type Handler,
  isolateObjectProperty,
  type TaskConfig,
} from 'frogbot';

import { importExportError } from './errors.js';
import { attachExportFile, withExportFile } from './exportFile.js';

type ExportBody = { collectionSlug?: unknown; drafts?: unknown; [key: string]: unknown };

/**
 * Fixes Payload's export collection. Payload filters exports on `_status` whenever the target has
 * versions, but only collections with drafts have `_status`, so every export of a versioned
 * collection without drafts failed. The download endpoint also streamed from collections the user
 * can't read, and the denial was thrown inside the stream, so the request never answered.
 */
export function withExportFixes(collection: CollectionConfig): CollectionConfig {
  return {
    ...collection,
    endpoints:
      collection.endpoints &&
      collection.endpoints.map((endpoint) => withExportEndpoint(endpoint, collection.slug)),
    hooks: {
      ...collection.hooks,
      beforeOperation: [includeAllVersions, ...(collection.hooks?.beforeOperation ?? [])],
    },
  };
}

/**
 * Keeps a saved export's rows as text, because the engine holds every row as an object and then
 * twice more as text. Wrap the collection after the app's override, so its hooks get the whole file.
 */
export function withExportSaves(collection: CollectionConfig): CollectionConfig {
  const { hooks = {} } = collection;

  return {
    ...collection,
    hooks: { ...hooks, beforeOperation: [saveAsText(hooks.beforeOperation ?? [])] },
  };
}

/** Fixes the queued export task the way `withExportFixes` fixes the collection. */
export function withExportTaskFixes(task: TaskConfig): TaskConfig {
  const { handler } = task;

  if (typeof handler !== 'function') return task;

  const fixed: typeof handler = (args) =>
    withExportFile(async () =>
      handler({
        ...args,
        req: isolateObjectProperty(args.req, 'file'),
        input: withoutStatusFilter(args.req, args.input as ExportBody),
      }),
    );

  return { ...task, handler: fixed };
}

function saveAsText(hooks: CollectionBeforeOperationHook[]): CollectionBeforeOperationHook {
  return (hookArgs) => {
    const { operation, req } = hookArgs;

    const run = async () => {
      let { args } = hookArgs;

      for (const hook of hooks) {
        args = (await hook({ ...hookArgs, args } as typeof hookArgs)) ?? args;
        attachExportFile(req);
      }

      return args;
    };

    if (operation === 'update') attachExportFile(req);

    return operation === 'create' ? withExportFile(run) : run();
  };
}

const includeAllVersions: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  if (operation !== 'create') return args;

  const data = (args as { data?: ExportBody }).data;

  return data ? { ...args, data: withoutStatusFilter(req, data) } : args;
};

function withExportEndpoint(endpoint: Endpoint, exportsSlug: string): Endpoint {
  const { handler, method, path } = endpoint;

  if (method !== 'post') return endpoint;

  if (path === '/download') return { ...endpoint, handler: checkedDownload(handler, exportsSlug) };

  if (path === '/export-preview') return { ...endpoint, handler: previewDrafts(handler) };

  return endpoint;
}

function checkedDownload(handler: Handler, exportsSlug: string): Handler {
  return async (req) => {
    const body = typeof req.json === 'function' ? await req.json() : undefined;
    const data = (body as { data?: ExportBody } | undefined)?.data;

    if (!data) throw frogbotError('request.invalid', 'Send the export settings as `data`.');

    const collectionSlug = typeof data.collectionSlug === 'string' ? data.collectionSlug : '';
    const target = req.frogbot.collections[collectionSlug]?.config;

    const served: string[] | undefined =
      req.frogbot.collections[exportsSlug]?.config.admin.custom?.['plugin-import-export']
        ?.collectionSlugs;

    if (!target || (served && !served.includes(collectionSlug))) {
      throw importExportError(
        'import-export.collection-not-exportable',
        `Collection "${collectionSlug}" can't be exported here.`,
      );
    }

    const allowed = await executeAccess(
      { disableErrors: true, req, slug: collectionSlug },
      target.access.read,
    );

    if (!allowed) {
      throw req.user
        ? importExportError('import-export.export-not-allowed')
        : frogbotError('auth.unauthenticated');
    }

    const patched = { ...body, data: withoutStatusFilter(req, data) };

    return handler(Object.assign(req, { json: () => Promise.resolve(patched) }));
  };
}

function previewDrafts(handler: Handler): Handler {
  return async (req) => {
    await addDataAndFileToRequest(req);

    const data = req.data as { collectionSlug?: unknown; draft?: unknown } | undefined;

    const patched =
      data && !hasDrafts(req, data.collectionSlug) ? { ...data, draft: 'yes' } : (data ?? {});

    return handler(Object.assign(req, { text: () => Promise.resolve(JSON.stringify(patched)) }));
  };
}

function withoutStatusFilter(req: FrogBotRequest, data: ExportBody): ExportBody {
  return hasDrafts(req, data.collectionSlug) ? data : { ...data, drafts: 'yes' };
}

function hasDrafts(req: FrogBotRequest, collectionSlug: unknown): boolean {
  if (typeof collectionSlug !== 'string') return true;

  const versions = req.frogbot.collections[collectionSlug]?.config.versions;

  return typeof versions === 'object' && Boolean(versions.drafts);
}

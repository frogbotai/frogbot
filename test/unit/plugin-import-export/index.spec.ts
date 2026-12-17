import type { CollectionConfig, FrogBotConfig, FrogBotRequest } from 'frogbot';
import type * as internalModule from 'frogbot/internal';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import type { ImportExportPluginOptions } from '../../../packages/plugins/plugin-import-export/src/index.js';
import { importExportPlugin } from '../../../packages/plugins/plugin-import-export/src/index.js';

const attached = vi.hoisted(() => ({ frogbot: { marker: 'frogbot' } }));

vi.mock('frogbot/internal', async (original) => ({
  ...(await original<typeof internalModule>()),
  attachRegisteredFrogBot: (req: { frogbot?: unknown }) =>
    req.frogbot ? req : Object.assign(req, { frogbot: attached.frogbot }),
}));

type Hook = (args: Record<string, unknown>) => unknown;

type CollectionOverride = NonNullable<ImportExportPluginOptions['overrideImportCollection']>;

function rename(slug: string): CollectionOverride {
  return ({ collection }) => ({ ...collection, slug });
}

const setups: { name: string; options: ImportExportPluginOptions; slugs: [string, string] }[] = [
  { name: 'the default collections', options: { collections: [] }, slugs: ['imports', 'exports'] },
  {
    name: 'renamed collections',
    options: {
      collections: [],
      overrideImportCollection: rename('csv-imports'),
      overrideExportCollection: rename('csv-exports'),
    },
    slugs: ['csv-imports', 'csv-exports'],
  },
  {
    name: 'per-collection collections',
    options: {
      collections: [
        {
          slug: 'posts',
          import: { overrideCollection: rename('post-imports') },
          export: { overrideCollection: rename('post-exports') },
        },
      ],
    },
    slugs: ['post-imports', 'post-exports'],
  },
];

async function buildCollections(options: ImportExportPluginOptions) {
  const config = await importExportPlugin(options)({
    secret: 'test',
    db: {},
    collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
  } as unknown as FrogBotConfig);

  return config.collections ?? [];
}

function createRequest() {
  const queue = vi.fn();

  const req = {
    payload: {
      collections: { posts: { config: { custom: {} } } },
      jobs: { queue },
      logger: { error: vi.fn(), info: vi.fn() },
    },
    transactionID: 7,
    user: { collection: 'users', id: 1 },
  };

  return { queue, req };
}

async function runAfterChange(collection: CollectionConfig | undefined, doc: object) {
  const { queue, req } = createRequest();

  for (const hook of (collection?.hooks?.afterChange ?? []) as Hook[]) {
    await hook({ collection, doc, operation: 'create', previousDoc: {}, req });
  }

  return { queue, req };
}

type ImportBeforeArgs = {
  data: Record<string, unknown>[];
  originalData: Record<string, unknown>[];
  importDoc: Record<string, unknown>;
};

function importBefore(collection: CollectionConfig | undefined) {
  const custom = collection?.custom?.['plugin-import-export'] as {
    importHooks: { before: (args: Record<string, unknown>) => Promise<unknown> };
  };

  return (args: ImportBeforeArgs) =>
    custom.importHooks.before({
      ...args,
      batchNumber: 1,
      format: 'csv',
      req: { frogbot: { collections: { posts: { config: { flattenedFields: postFields } } } } },
      totalBatches: 1,
    });
}

const postFields = [{ name: 'title', type: 'text' }];

describe('importExportPlugin', () => {
  afterEach(() => {
    vi.doUnmock('@payloadcms/plugin-import-export');
    vi.resetModules();
  });

  it.each(setups)(
    'an import create on $name queues its job with the create request',
    async ({ options, slugs }) => {
      const collections = await buildCollections(options);
      const imports = collections.find(({ slug }) => slug === slugs[0]);

      const { queue, req } = await runAfterChange(imports, {
        id: 1,
        collectionSlug: 'posts',
        status: 'pending',
      });

      expect(queue).toHaveBeenCalledOnce();
      expect(queue.mock.calls[0][0]).toMatchObject({ task: 'createCollectionImport', req });
      expect(queue.mock.calls[0][0].req).toBe(req);
    },
  );

  it.each(setups)(
    'an export create on $name queues its job with the create request',
    async ({ options, slugs }) => {
      const collections = await buildCollections(options);
      const exports = collections.find(({ slug }) => slug === slugs[1]);

      const { queue, req } = await runAfterChange(exports, {
        id: 1,
        name: 'posts.csv',
        collectionSlug: 'posts',
        format: 'csv',
      });

      expect(queue).toHaveBeenCalledOnce();
      expect(queue.mock.calls[0][0]).toMatchObject({ task: 'createCollectionExport', req });
      expect(queue.mock.calls[0][0].req).toBe(req);
    },
  );

  it.each(setups)(
    'the import collection on $name keeps 2 afterChange hooks and gains the column fields',
    async ({ options, slugs }) => {
      const collections = await buildCollections(options);
      const imports = collections.find(({ slug }) => slug === slugs[0]);
      const names = imports?.fields.map((field) => ('name' in field ? field.name : undefined));

      expect(imports?.hooks?.afterChange).toHaveLength(2);
      expect(names).toEqual(expect.arrayContaining(['columnMap', 'headerKey']));
      expect(names?.indexOf('columnMap')).toBe(names!.indexOf('preview') - 2);
    },
  );

  it.each([
    { ai: undefined, expected: false },
    { ai: { defaultModel: 'openai/gpt-5.5' }, expected: true },
    { ai: { smallModel: 'openai/gpt-5.4-mini' }, expected: true },
  ])('the Columns field gets the client component with ai $expected', async ({ ai, expected }) => {
    const config = await importExportPlugin({ collections: [] })({
      secret: 'test',
      db: {},
      ...(ai && { ai }),
      collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
    } as unknown as FrogBotConfig);

    const imports = config.collections?.find(({ slug }) => slug === 'imports');
    const columnMap = imports?.fields.find(
      (field) => 'name' in field && field.name === 'columnMap',
    );

    expect(columnMap?.admin?.components).toEqual({
      Field: {
        path: '@frogbotai/plugin-import-export/client#ImportColumnsField',
        clientProps: { ai: expected },
      },
    });
  });

  it('the all-collections default rewrites rows on every collection', async () => {
    const collections = await buildCollections({ collections: [] });
    const posts = collections.find(({ slug }) => slug === 'posts');

    const rows = await importBefore(posts)({
      data: [{ 'Post Title': 'Hello' }],
      originalData: [{ 'Post Title': 'Hello' }],
      importDoc: {
        columnMap: { headers: ['Post Title'], columns: [{ header: 'Post Title', field: 'title' }] },
      },
    });

    expect(rows).toEqual([{ title: 'Hello' }]);
    expect(posts?.hooks?.beforeOperation).toHaveLength(1);
  });

  it("the app's hooks.before runs after the rewrite and sees FrogBot keys", async () => {
    const appBefore = vi.fn(({ data }: { data: unknown[] }) => [...data, { title: 'Added' }]);

    const collections = await buildCollections({
      collections: [{ slug: 'posts', import: { hooks: { before: appBefore as never } } }],
    });

    const posts = collections.find(({ slug }) => slug === 'posts');

    const rows = await importBefore(posts)({
      data: [{ Headline: 'Hello' }],
      originalData: [{ Headline: 'Hello' }],
      importDoc: {
        columnMap: { headers: ['Headline'], columns: [{ header: 'Headline', field: 'title' }] },
      },
    });

    expect(appBefore.mock.calls[0][0].data).toEqual([{ title: 'Hello' }]);
    expect(rows).toEqual([{ title: 'Hello' }, { title: 'Added' }]);
  });

  it.each([
    { kind: 'import', option: 'overrideImportCollection', expected: 2 },
    { kind: 'export', option: 'overrideExportCollection', expected: 1 },
  ] as const)(
    'a Payload $kind collection with a different afterChange hook count fails the build with a code, path and next step',
    async ({ kind, option, expected }) => {
      vi.doMock('@payloadcms/plugin-import-export', () => ({
        importExportPlugin: (options: ImportExportPluginOptions) => async (config: unknown) => {
          await options[option]!({
            collection: { slug: `${kind}s`, fields: [], hooks: { afterChange: [] } },
          });

          return config;
        },
      }));

      const { importExportPlugin: mockedPlugin } =
        await import('../../../packages/plugins/plugin-import-export/src/index.js');

      await expect(mockedPlugin({ collections: [] })({} as FrogBotConfig)).rejects.toMatchObject({
        name: 'ConfigIssueError',
        code: 'IMPORT_EXPORT_HOOKS',
        path: `plugins.importExport.${option}`,
        message: expect.stringMatching(
          new RegExp(
            `^\\[plugin-import-export\\] Expected ${expected} afterChange hooks on the ${kind} collection '${kind}s', found 0\\. ` +
              `Your ${option} runs after this check, so it isn't the cause: add your own hooks to the collection it returns\\. ` +
              `The engine this plugin wraps, @payloadcms/plugin-import-export, is installed at a different version than it supports \\(.+\\): remove any override of it and reinstall @frogbotai/plugin-import-export\\.$`,
          ),
        ),
      });
    },
  );

  it("gives the app's batch hooks and limits FrogBot's request", async () => {
    const seen: Record<string, unknown> = {};
    const record =
      (name: string, result?: unknown) =>
      ({ req }: { req: FrogBotRequest }) => {
        seen[name] = req.frogbot;

        return result;
      };

    const collections = await buildCollections({
      collections: [
        {
          slug: 'posts',
          import: {
            hooks: {
              after: record('import.after') as never,
              before: record('import.before', []) as never,
            },
            limit: record('import.limit', 5) as () => number,
          },
          export: {
            hooks: {
              after: record('export.after') as never,
              before: record('export.before', []) as never,
            },
            limit: record('export.limit', 5) as () => number,
          },
        },
      ],
      importLimit: record('importLimit', 9) as () => number,
      exportLimit: record('exportLimit', 9) as () => number,
    });

    const custom = collections.find(({ slug }) => slug === 'posts')?.custom?.[
      'plugin-import-export'
    ] as Record<string, Record<string, (args: object) => unknown>>;

    const payloadRequest = () => ({ payload: {} });

    await custom.importHooks.after({ req: payloadRequest() });
    await custom.exportHooks.before({ req: payloadRequest() });
    await custom.exportHooks.after({ req: payloadRequest() });
    await (custom.importLimit as unknown as (args: object) => unknown)({ req: payloadRequest() });
    await (custom.exportLimit as unknown as (args: object) => unknown)({ req: payloadRequest() });

    expect(seen).toEqual({
      'import.after': attached.frogbot,
      'export.before': attached.frogbot,
      'export.after': attached.frogbot,
      'import.limit': attached.frogbot,
      'export.limit': attached.frogbot,
    });

    type Options = ImportExportPluginOptions;
    type ImportSide = Extract<NonNullable<Options['collections'][number]['import']>, object>;
    type ExportSide = Extract<NonNullable<Options['collections'][number]['export']>, object>;
    type RequestOf<F> = F extends (args: infer A) => unknown
      ? A extends { req: infer R }
        ? R
        : never
      : never;

    expectTypeOf<
      RequestOf<NonNullable<ImportSide['hooks']>['before']>
    >().toEqualTypeOf<FrogBotRequest>();
    expectTypeOf<
      RequestOf<NonNullable<ImportSide['hooks']>['after']>
    >().toEqualTypeOf<FrogBotRequest>();
    expectTypeOf<
      RequestOf<NonNullable<ExportSide['hooks']>['before']>
    >().toEqualTypeOf<FrogBotRequest>();
    expectTypeOf<
      RequestOf<NonNullable<ExportSide['hooks']>['after']>
    >().toEqualTypeOf<FrogBotRequest>();
    expectTypeOf<
      RequestOf<Extract<Options['importLimit'], (...args: never[]) => unknown>>
    >().toEqualTypeOf<FrogBotRequest>();
    expectTypeOf<
      RequestOf<Extract<ImportSide['limit'], (...args: never[]) => unknown>>
    >().toEqualTypeOf<FrogBotRequest>();
  });
});

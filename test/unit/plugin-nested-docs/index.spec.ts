import type { FrogBotConfig } from 'frogbot';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  nestedDocsPlugin,
  type NestedDocsPluginOptions,
} from '../../../packages/plugins/plugin-nested-docs/src/index.js';

type Page = Record<string, unknown> & { id: number };

type Hook = (args: Record<string, unknown>) => Promise<unknown>;

type Find = { where: { parent: { equals?: number; in?: number[] } } };

type Update = { id: number; data: Partial<Page> };

const generateURL = (docs: Record<string, unknown>[]) =>
  docs.map(({ slug }) => `/${slug}`).join('');

async function createSite(
  options: Partial<NestedDocsPluginOptions> = {},
  drafts = false,
  own: { fields?: unknown[]; hooks?: Record<string, Hook[]> } = {},
) {
  const { collections } = await nestedDocsPlugin({
    collections: ['pages'],
    generateURL,
    ...options,
  })({
    collections: [
      {
        slug: 'pages',
        admin: { useAsTitle: 'title' },
        fields: [],
        versions: { drafts },
        ...own,
      },
    ],
  } as unknown as FrogBotConfig);

  const [collection] = collections;
  const hooks = collection.hooks as unknown as { afterChange: Hook[]; beforeChange: Hook[] };
  const pages = new Map<number, Page>();
  const calls = { reads: 0, writes: 0 };
  const logger = { error: vi.fn() };

  const payload = {
    config: {},
    logger,
    find: ({ where: { parent } }: Find) => {
      calls.reads++;

      const parents = parent.in ?? [parent.equals];
      const docs = [...pages.values()].filter((page) => parents.includes(page.parent as number));

      return Promise.resolve({ docs: structuredClone(docs) });
    },
    findByID: ({ id }: { id: number }) => {
      calls.reads++;

      return Promise.resolve(structuredClone(pages.get(id) ?? null));
    },
    update: async ({ id, data }: Update) => {
      calls.writes++;

      const originalDoc = pages.get(id) ?? { id };
      const args = { collection, operation: 'update', originalDoc, req: { payload } };

      for (const hook of hooks.beforeChange) await hook({ ...args, data });

      const doc = { ...originalDoc, ...data };

      pages.set(id, doc);

      for (const hook of hooks.afterChange) await hook({ ...args, doc, previousDoc: originalDoc });
    },
  };

  const save = async (id: number, data: Partial<Page>) => {
    Object.assign(calls, { reads: 0, writes: 0 });

    await payload.update({ id, data });

    return { ...calls };
  };

  return { logger, pages, save };
}

type Site = Awaited<ReturnType<typeof createSite>>;

async function plant({ save }: Site, sections: number, pagesPerSection: number) {
  await save(1, { slug: 'root', title: 'Root' });

  for (let section = 1; section <= sections; section++) {
    await save(section * 100, { parent: 1, slug: `s${section}`, title: `S${section}` });

    for (let page = 1; page <= pagesPerSection; page++) {
      const id = section * 100 + page;

      await save(id, { parent: section * 100, slug: `p${id}`, title: `P${id}` });
    }
  }
}

describe('nestedDocsPlugin', () => {
  let site: Site;

  const urlOf = (id: number) => (site.pages.get(id)!.breadcrumbs as { url: string }[]).at(-1)!.url;

  beforeEach(async () => {
    site = await createSite();
  });

  it.each([1, 30])(
    'reads each level once and saves nothing below, with %i pages in each section',
    async (pagesPerSection) => {
      await plant(site, 3, pagesPerSection);

      expect(await site.save(1, { body: 'Fixed a typo' })).toEqual({ reads: 4, writes: 1 });
    },
  );

  it('saves every page below after a rename', async () => {
    await plant(site, 3, 5);

    const { writes } = await site.save(1, { slug: 'home', title: 'Home' });

    expect(writes).toBe(19);
    expect(urlOf(305)).toBe('/home/s3/p305');
  });

  it('saves only the branch a rename reaches', async () => {
    await plant(site, 3, 5);

    const { writes } = await site.save(200, { slug: 'moved' });

    expect(writes).toBe(6);
    expect(urlOf(205)).toBe('/root/moved/p205');
  });

  it('repairs breadcrumbs that went stale further down', async () => {
    await plant(site, 3, 5);

    site.pages.set(200, { ...site.pages.get(200)!, slug: 'imported' });

    await site.save(1, { body: 'Fixed a typo' });

    expect(urlOf(205)).toBe('/root/imported/p205');
    expect((await site.save(1, { body: 'Fixed another' })).writes).toBe(1);
  });

  it('keeps the save when a page below has no URL to generate', async () => {
    site = await createSite({
      generateURL: (docs) => docs.map(({ slug }) => `/${(slug as string).trim()}`).join(''),
    });

    await plant(site, 1, 1);

    site.pages.set(101, { ...site.pages.get(101)!, slug: undefined });

    await site.save(1, { body: 'Fixed a typo' });

    expect(site.pages.get(1)!.body).toBe('Fixed a typo');
    expect(site.logger.error).toHaveBeenCalled();
  });

  it.each(['beforeOperation', 'beforeValidate', 'beforeChange', 'afterChange', 'afterOperation'])(
    'still saves every page below when the collection has its own %s hook',
    async (name) => {
      site = await createSite({}, false, { hooks: { [name]: [() => Promise.resolve()] } });

      await plant(site, 3, 5);

      expect((await site.save(1, { body: 'Fixed a typo' })).writes).toBe(19);
    },
  );

  it.each(['beforeValidate', 'beforeChange', 'afterChange'])(
    'still saves every page below when a nested field has a %s hook',
    async (name) => {
      const hooked = { name: 'summary', type: 'text', hooks: { [name]: [() => undefined] } };

      const blocks = {
        name: 'content',
        type: 'blocks',
        blocks: [{ slug: 'hero', fields: [{ type: 'row', fields: [hooked] }] }],
      };

      site = await createSite({}, false, {
        fields: [{ type: 'tabs', tabs: [{ label: 'Content', fields: [blocks] }] }],
      });

      await plant(site, 3, 5);

      expect((await site.save(1, { body: 'Fixed a typo' })).writes).toBe(19);
    },
  );

  it('saves nothing below when the collection only has read and delete hooks', async () => {
    const hook = () => Promise.resolve();

    site = await createSite({}, false, { hooks: { afterRead: [hook], beforeDelete: [hook] } });

    await plant(site, 3, 5);

    expect((await site.save(1, { body: 'Fixed a typo' })).writes).toBe(1);
  });

  it('leaves the pages below a draft alone', async () => {
    site = await createSite({}, true);

    await plant(site, 1, 1);

    expect(await site.save(1, { _status: 'draft', title: 'Draft' })).toEqual({
      reads: 0,
      writes: 1,
    });
  });
});

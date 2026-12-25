import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  getPaletteThumbnail,
  type PaletteCollection,
} from '../../../../packages/ui/src/admin/elements/CommandPalette/buildPaletteModel.js';
import {
  type RecordResult,
  searchCollection,
} from '../../../../packages/ui/src/admin/elements/CommandPalette/searchRecords.js';
import type { BootedFrogBot } from '../../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../../__helpers/shared/bootFrogBot.js';
import { databasePath, staticDir } from './config.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const password = 'palette-password';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('Cmd+K subtitles and images over REST', () => {
  let booted: BootedFrogBot;
  let authorization: string;
  let ids: Record<'aspen' | 'deleted' | 'harbor' | 'otherTenant' | 'post', number>;

  const create = (collection: string, data: Record<string, unknown>, extra = {}) =>
    booted.frogbot.create({
      collection,
      data,
      overrideAccess: true,
      ...extra,
    }) as Promise<{ id: number }>;

  const deals = (overrides: Partial<PaletteCollection> = {}): PaletteCollection => {
    const config = booted.payload.config.collections.find(({ slug }) => slug === 'deals');
    const frogbot = config?.admin.custom?.frogbot as { useAsSubtitle?: string[] } | undefined;

    return {
      index: 'content',
      label: 'Deals',
      searchFields: ['name'],
      slug: 'deals',
      subtitleFields: frogbot?.useAsSubtitle,
      titleField: 'name',
      ...overrides,
    };
  };

  const search = async (collection: PaletteCollection) => {
    const fetch: typeof globalThis.fetch = (input, init) =>
      globalThis.fetch(new URL(String(input), booted.baseUrl), {
        ...init,
        headers: { ...(init?.headers as Record<string, string>), authorization },
      });

    const results = await searchCollection({
      apiRoute: '/api',
      collection,
      fetch,
      text: 'Renewal',
    });

    return Object.fromEntries(results.map((result) => [result.id, result])) as Record<
      number,
      RecordResult
    >;
  };

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'search-sqlite-palette');

    await create('palette-users', { email: 'a@palette.test', password, tenant: 'a' });

    const login = await booted.restClient.post<{ token: string }>('/api/palette-users/login', {
      email: 'a@palette.test',
      password,
    });

    authorization = `JWT ${login.body.token}`;

    const company = (name: string, tenant = 'a') =>
      create('companies', { code: `${name}-code`, name, tenant });

    const image = (name: string, tenant: string, collection = 'media') =>
      create(
        collection,
        { alt: name, tenant },
        { file: { data: png, mimetype: 'image/png', name: `${name}.png`, size: png.length } },
      );

    const [harbor, aspen, other, gone] = await Promise.all([
      company('Harbor'),
      company('Aspen'),
      company('Other', 'b'),
      company('Gone'),
    ]);

    const [logoA, logoB] = await Promise.all([image('harbor', 'a'), image('other', 'b')]);
    const deal = (data: Record<string, unknown>) =>
      create('deals', { name: 'Renewal', tenant: 'a', ...data });

    ids = {
      aspen: (await deal({ company: aspen.id, region: 'East region' })).id,
      deleted: (await deal({ company: gone.id, region: '' })).id,
      harbor: (
        await deal({
          company: harbor.id,
          logo: logoA.id,
          meta: { stage: 'Negotiation' },
          region: 'West region',
        })
      ).id,
      otherTenant: (await deal({ company: other.id, logo: logoB.id, region: 'North' })).id,
      post: (
        await create('posts', {
          hero: (await image('hero', 'a', 'covers')).id,
          name: 'Renewal',
          note: 'unrelated',
          tenant: 'a',
        })
      ).id,
    };

    await booted.frogbot.delete({ collection: 'companies', id: gone.id, overrideAccess: true });
  });

  afterAll(async () => {
    await booted.shutdown();
    await rm(databasePath, { force: true });
    await rm(staticDir, { force: true, recursive: true });
  });

  it.each([
    ['"contains", at depth 0', { index: undefined }],
    ['the search index, at depth 0', { searchFields: ['region'] }],
  ])('resolves virtual path subtitles on %s, readable values only', async (_, overrides) => {
    const results = await search(deals(overrides));

    expect(results).toEqual({
      [ids.aspen]: { id: ids.aspen, subtitle: 'Aspen · East region', title: 'Renewal' },
      [ids.deleted]: { id: ids.deleted, title: 'Renewal' },
      [ids.harbor]: {
        id: ids.harbor,
        subtitle: 'Harbor · West region · Negotiation',
        title: 'Renewal',
      },
      [ids.otherTenant]: { id: ids.otherTenant, subtitle: 'North', title: 'Renewal' },
    });
  });

  it.each([
    ['"contains"', { index: undefined }],
    ['the search index', { searchFields: ['region'] }],
  ])(
    'loads readable images in the same %s request, and none for another tenant',
    async (_, overrides) => {
      const thumbnail = getPaletteThumbnail({
        collection: booted.payload.config.collections.find(({ slug }) => slug === 'deals')!,
        collections: booted.payload.config.collections,
      });

      expect(thumbnail).toMatchObject({ field: 'logo', upload: false });

      const results = await search(deals({ ...overrides, thumbnail }));

      expect(results[ids.harbor]).toEqual({
        id: ids.harbor,
        subtitle: 'Harbor · West region · Negotiation',
        thumbnailURL: expect.stringMatching(/harbor\.png$/) as string,
        title: 'Renewal',
      });
      expect(results[ids.otherTenant]).toEqual({
        id: ids.otherTenant,
        subtitle: 'North',
        title: 'Renewal',
      });
      expect(results[ids.aspen]?.thumbnailURL).toBeUndefined();
    },
  );

  it.each([
    ['"contains"', { index: undefined }],
    ['the search index', { searchFields: ['note'] }],
  ])('shows an image whose upload collection sets defaultPopulate on %s', async (_, overrides) => {
    const config = booted.payload.config.collections.find(({ slug }) => slug === 'posts')!;
    const thumbnail = getPaletteThumbnail({
      collection: config,
      collections: booted.payload.config.collections,
    });

    expect(thumbnail).toMatchObject({ field: 'hero', upload: false });

    const results = await search({
      index: 'content',
      label: 'Posts',
      searchFields: ['name'],
      slug: 'posts',
      thumbnail,
      titleField: 'name',
      ...overrides,
    });

    expect(results[ids.post]).toEqual({
      id: ids.post,
      thumbnailURL: expect.stringMatching(/hero\.png$/) as string,
      title: 'Renewal',
    });
  });
});

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { SanitizedCollectionConfig, SelectIncludeType } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getCardSelect } from '../../packages/ui/src/admin/views/cards/select';
import {
  getCardThumbnailPopulate,
  getCardThumbnailURL,
  resolveCardThumbnail,
} from '../../packages/ui/src/admin/views/cards/thumbnail';
import { appendQuery, getPath } from '../../packages/ui/src/admin/views/cells';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const adapterLabel = process.env.FROGBOT_DATABASE || 'sqlite';

type Row = Record<string, unknown> & { id: number | string };

const LONG = 'A long transcript. '.repeat(2_000);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGNgaGAAIgADhwEBNuNewQAAAABJRU5ErkJggg==',
  'base64',
);

const SELECTED = [
  'id',
  'body',
  'city',
  'cover',
  'createdAt',
  'done',
  'due',
  'extra.size',
  'links',
  'mentions',
  'meta.at',
  'meta.deep.code',
  'meta.kind',
  'meta.lead',
  'owner',
  'ownerName',
  'plain',
  'status',
  'summary',
  'tags',
  'title',
  '_status',
];

const WHOLE = ['bodySize', 'salary', 'spot', 'secret', 'steps'];

function random(seed: number) {
  let state = seed;

  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;

    return state / 2_147_483_648;
  };
}

describe(`gallery select (${adapterLabel})`, () => {
  let booted: BootedFrogBot;
  let records: SanitizedCollectionConfig;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);

    const { frogbot, payload } = booted;

    await clearAndSeed(frogbot, 'empty');
    records = payload.collections.records.config;

    const image = await payload.create({
      collection: 'images',
      data: { alt: 'Cover' },
      file: { data: PNG, mimetype: 'image/png', name: 'cover.png', size: PNG.length },
    });

    const people = [];

    for (const name of ['Ana', 'Sam']) {
      people.push(await payload.create({ collection: 'people', data: { bio: LONG, name } }));
    }

    for (let index = 0; index < 8; index += 1) {
      const person = people[index % 2];
      const record = await payload.create({
        collection: 'records',
        data: {
          _status: index % 3 ? 'published' : 'draft',
          body: LONG,
          boss: person.id,
          spot: [10 + index, 20],
          city: index % 2 ? 'Oslo' : 'Rome',
          cover: index % 4 ? image.id : undefined,
          done: index % 2 === 0,
          due: '2026-05-01T12:00:00.000Z',
          due_tz: 'Asia/Tokyo',
          extra: { size: index },
          links: [
            { relationTo: 'people', value: person.id },
            { relationTo: 'people', value: people[0].id },
          ],
          meta: {
            at: '2026-06-01T12:00:00.000Z',
            at_tz: 'Asia/Tokyo',
            deep: { code: `code-${index}` },
            kind: 'kind',
            lead: person.id,
            mate: person.id,
            notes: LONG,
          },
          owner: person.id,
          plain: 'plain',
          salary: 100,
          secret: 'secret',
          steps: [{ text: 'one' }],
          summary: 'summary',
          tags: ['red'],
          title: `Record ${index}`,
        },
      });

      if (index % 2) {
        await payload.update({
          id: record.id,
          collection: 'records',
          data: { title: `Eintrag ${index}` },
          locale: 'de',
        });
      }

      await payload.update({ id: person.id, collection: 'people', data: { record: record.id } });
    }
  });

  afterAll(() => booted.shutdown());

  const selectFor = (
    columns: string[],
    thumbnail = resolveCardThumbnail({
      collectionConfig: records,
      view: {},
    }),
  ) =>
    getCardSelect({
      collectionConfig: records,
      columns: columns.map((accessor) => ({ accessor, active: true })),
      components: undefined,
      thumbnail,
    });

  const find = async (select: SelectIncludeType | undefined, locale: 'de' | 'en') => {
    const { docs } = await booted.payload.find({
      collection: 'records',
      depth: 1,
      locale,
      overrideAccess: false,
      populate: getCardThumbnailPopulate({
        collectionConfig: records,
        collections: booted.payload.config.collections,
        thumbnail: resolveCardThumbnail({ collectionConfig: records, view: {} }),
      }),
      select,
      sort: 'createdAt',
    });

    return docs as unknown as Row[];
  };

  const drawn = (row: Row, columns: string[]) => ({
    id: row.id,
    cells: columns.map((column) => [column, getPath(row, column), getPath(row, `${column}_tz`)]),
    done: row.done,
    image: getCardThumbnailURL(row, resolveCardThumbnail({ collectionConfig: records, view: {} })),
    title: row.title,
    updatedAt: row.updatedAt,
  });

  it('draws the same cards from the selected fields as from whole records, for random columns', async () => {
    const next = random(7);

    for (let round = 0; round < 60; round += 1) {
      const columns = SELECTED.filter(() => next() < 0.3);
      const locale = round % 2 ? 'de' : 'en';
      const select = selectFor(columns);

      expect(select).toBeDefined();

      const [whole, selected] = [await find(undefined, locale), await find(select, locale)];

      expect(selected).toHaveLength(8);
      expect(selected.map((row) => drawn(row, columns))).toEqual(
        whole.map((row) => drawn(row, columns)),
      );
    }
  });

  it('compares columns that hold a value, so an empty answer never passes for the same one', async () => {
    const whole = await find(undefined, 'en');

    expect(
      SELECTED.filter((column) =>
        whole.every((row) => [null, undefined].includes(getPath(row, column) as null | undefined)),
      ),
    ).toEqual([]);
  });

  it.each(WHOLE)('loads whole records when a card shows %s', (column) => {
    expect(selectFor(['city', column])).toBeUndefined();
  });

  it.each([
    ['bossName'],
    ['groupOwnerName'],
    ['groupOwnerName', 'meta.kind'],
    ['groupOwnerName', 'groupMateName'],
  ])('draws the virtual %s with %s as from whole records', async (...columns) => {
    const [whole, selected] = [await find(undefined, 'en'), await find(selectFor(columns), 'en')];

    expect(whole.map((row) => row[columns[0]])).toContain('Ana');
    expect(selected.map((row) => drawn(row, columns))).toEqual(
      whole.map((row) => drawn(row, columns)),
    );
  });

  it('leaves the long text out, in the page and in the live fetch', async () => {
    const select = selectFor(['status', 'owner']);
    const [whole, selected] = [await find(undefined, 'en'), await find(select, 'en')];

    expect(JSON.stringify(whole).length).toBeGreaterThan(20 * JSON.stringify(selected).length);

    const body = new URLSearchParams({ depth: '1', sort: 'createdAt' });

    appendQuery(body, 'select', select);

    const response = await fetch(`${booted.baseUrl}/api/records`, {
      body: body.toString(),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-HTTP-Method-Override': 'GET',
      },
      method: 'POST',
    });

    const { docs } = (await response.json()) as { docs: Row[] };

    expect(docs.map((row) => Object.keys(row).sort())).toEqual(
      selected.map((row) => Object.keys(row).sort()),
    );
  });
});

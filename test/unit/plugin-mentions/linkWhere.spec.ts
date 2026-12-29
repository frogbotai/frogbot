import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { buildConfig, type CollectionConfig, type Where } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { commentsPlugin } from '../../../packages/plugins/plugin-comments/src/index.js';
import { mentionsPlugin } from '../../../packages/plugins/plugin-mentions/src/index.js';
import { linkWhere } from '../../../packages/plugins/plugin-mentions/src/indexing/linkWhere.js';

type Id = number | string;

type Link = { relationTo: string; value: Id };

type Mention = { comment?: Id; id: Id; source: Link; target: Link };

const open = { create: () => true, delete: () => true, read: () => true, update: () => true };
const body = { name: 'body', type: 'richText' } as const;
const slugs = ['notes', 'case-files', 'coded', 'counted'];
const textIds = ['1', 'A-2', '1.5', '64b7f0c2a1d3e4f5a6b7c8d9', "it's"];
const numberIds = [1, 2, 1.5, -3, 123456789];

const collections: CollectionConfig[] = [
  { slug: 'users', auth: true, access: open, fields: [] },
  { slug: 'notes', trash: true, access: open, fields: [body] },
  { slug: 'case-files', access: open, fields: [body] },
  { slug: 'coded', access: open, fields: [{ name: 'id', type: 'text', required: true }, body] },
  { slug: 'counted', access: open, fields: [{ name: 'id', type: 'number', required: true }, body] },
];

const apart = (field: string, { relationTo, value }: Link): Where => ({
  and: [
    { [`${field}.relationTo`]: { equals: relationTo } },
    { [`${field}.value`]: { equals: value } },
  ],
});

const paragraph = (text: string) => ({
  type: 'paragraph',
  children: [{ type: 'text', text, version: 1 }],
  direction: null,
  format: '',
  indent: 0,
  version: 1,
});

const text = {
  root: { ...paragraph(''), type: 'root', children: [paragraph('Hi')] },
};

let state = 19;

const int = (max: number) => {
  state = (state * 1664525 + 1013904223) % 4294967296;

  return Math.floor((state / 4294967296) * max);
};

const pick = <T>(items: readonly T[]): T => items[int(items.length)];

describe('the mentions of one record', () => {
  const records: Link[] = [];
  let dir: string;
  let frogbot: FrogBot;
  let made = 0;
  let mentions: Mention[] = [];

  const find = async (where: Where = {}) => {
    const { docs } = await frogbot.find({
      collection: 'mentions',
      depth: 0,
      overrideAccess: true,
      pagination: false,
      sort: 'id',
      where,
    });

    return docs.map(({ id }) => id);
  };

  const mention = async (source: Link, target: Link, comment?: Id) => {
    const key = `key-${made++}`;
    const { id } = await frogbot.create({
      collection: 'mentions',
      data: { chipId: key, comment, fieldPath: 'body', key, source, target },
      overrideAccess: true,
    });

    mentions.push({ comment, id, source, target });
  };

  const is = (link: Link, { relationTo, value }: Link) =>
    link.relationTo === relationTo && link.value === value;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'frogbot-mentions-where-'));

    const config = await buildConfig({
      secret: 'test-secret',
      collections,
      db: sqliteAdapter({ client: { url: `file:${join(dir, 'test.db')}` } }),
      editor: lexicalEditor(),
      plugins: [commentsPlugin({ collections: ['notes'] }), mentionsPlugin()],
      typescript: { autoGenerate: false },
    });

    frogbot = await new FrogBot().init({ config });

    for (const slug of slugs) {
      for (let index = 0; index < 5; index++) {
        const id = { coded: textIds, counted: numberIds }[slug]?.[index];
        const doc = await frogbot.create({
          collection: slug,
          data: id === undefined ? {} : { id },
          overrideAccess: true,
        });

        records.push({ relationTo: slug, value: doc.id });
      }
    }

    for (let index = 0; index < 120; index++) await mention(pick(records), pick(records));

    for (const record of records) await mention(record, record);
  }, 60_000);

  afterAll(async () => {
    await frogbot?.destroy();
    await rm(dir, { force: true, recursive: true });
  });

  it('finds the same rows as asking for the collection and the id apart', async () => {
    const req = await frogbot.createRequest({});

    for (const record of records) {
      for (const field of ['source', 'target'] as const) {
        const links = [record, { ...record, value: String(record.value) }];
        const own = mentions.filter((item) => is(item[field], record)).map(({ id }) => id);

        for (const link of links) {
          const found = await find(linkWhere(req, field, link));

          expect({ field, found, link }).toEqual({
            field,
            found: await find(apart(field, link)),
            link,
          });

          expect(new Set(found)).toEqual(new Set(own));
        }
      }
    }
  }, 60_000);

  it("deletes a record's own rows and those that link to it, and no others", async () => {
    for (const slug of slugs) {
      const record = records.find(({ relationTo }) => relationTo === slug)!;

      await frogbot.delete({ collection: slug, id: record.value, overrideAccess: true });

      mentions = mentions.filter(
        ({ source, target }) => !is(source, record) && !is(target, record),
      );

      expect(new Set(await find())).toEqual(new Set(mentions.map(({ id }) => id)));
    }
  }, 30_000);

  it("deletes a comment's rows and keeps the record's", async () => {
    const note = records.filter(({ relationTo }) => relationTo === 'notes')[1];
    const { id } = await frogbot.create({
      collection: 'comments',
      data: { body: text, collection: 'notes', documentId: String(note.value) },
      overrideAccess: true,
    });

    await mention(note, note, id);
    await frogbot.delete({ collection: 'comments', id, overrideAccess: true });

    mentions.pop();

    expect(new Set(await find())).toEqual(new Set(mentions.map((item) => item.id)));
  }, 30_000);

  it("hides a trashed record's rows, and shows them again when it is restored", async () => {
    const note = records.filter(({ relationTo }) => relationTo === 'notes')[2];
    const own = mentions.filter(({ source }) => is(source, note)).map(({ id }) => id);

    for (const deletedAt of [new Date().toISOString(), null]) {
      await frogbot.update({
        collection: 'notes',
        id: note.value,
        data: { deletedAt },
        overrideAccess: true,
        trash: true,
      });

      const hidden = new Set(await find({ trashed: { equals: true } }));

      expect(hidden).toEqual(new Set(deletedAt ? own : []));
    }

    expect(own.length).toBeGreaterThan(0);
  }, 30_000);

  it('saves and deletes a record without scanning every mention', async () => {
    const { client } = frogbot.db as unknown as {
      client: { execute: (query: unknown) => Promise<{ rows: Record<string, unknown>[] }> };
    };

    const original = client.execute.bind(client);
    const queries: { args: unknown[]; sql: string }[] = [];

    client.execute = (query) => {
      queries.push(query as (typeof queries)[number]);

      return original(query);
    };

    const { value: id } = records.filter(({ relationTo }) => relationTo === 'notes')[3];

    await frogbot.update({
      collection: 'notes',
      id,
      data: { body: text },
      overrideAccess: true,
    });

    await frogbot.delete({ collection: 'notes', id, overrideAccess: true });

    client.execute = original;

    const linked = queries.filter(({ sql }) => /^select.*join "mentions_rels"/is.test(sql));
    const plans = await Promise.all(
      linked.map(({ args, sql }) => original({ args, sql: `explain query plan ${sql}` })),
    );

    const scans = plans.flatMap(({ rows }) =>
      rows.map(({ detail }) => String(detail)).filter((detail) => /^SCAN (?!\()/.test(detail)),
    );

    expect(linked.length).toBeGreaterThan(2);
    expect(scans).toEqual([]);
  }, 30_000);
});

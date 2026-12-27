import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { type Access, buildConfig, executeAccess, type FrogBotRequest, type Where } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readAccess } from '../../../packages/plugins/plugin-mentions/src/access.js';
import {
  mentionedInField,
  mentionsPlugin,
} from '../../../packages/plugins/plugin-mentions/src/index.js';
import {
  limitedCollections,
  type LimitedRecord,
  limitedSlugs,
  seededRandom,
  type SeededUser,
  seedLimited,
  shakeLimited,
  shakeRule,
} from '../../__helpers/shared/limitedRecords.js';

const slug = 'chips';

const ownNotes: Where = { 'source.relationTo': { equals: 'own-notes' } };

let useOldRule = false;

async function everyRecordTheUserMayRead(req: FrogBotRequest): Promise<false | Where> {
  if (!req.user) return false;

  const or: Where[] = [];

  for (const source of limitedSlugs) {
    const { access } = req.frogbot.collections[source].config;
    const rule = await executeAccess({ disableErrors: true, req, slug: source }, access.read);
    const own: Where = { 'source.relationTo': { equals: source } };

    if (rule === true) or.push(own);
    if (!rule || rule === true) continue;

    const { docs } = await req.frogbot.find({
      collection: source,
      depth: 0,
      joins: false,
      overrideAccess: false,
      pagination: false,
      req,
      select: {},
    });

    const ids = docs.map(({ id }) => id);

    or.push(ids.length ? { and: [own, { 'source.value': { in: ids } }] } : { id: { in: [] } });
  }

  return {
    and: [{ or }, { removed: { not_equals: true } }, { trashed: { not_equals: true } }],
  };
}

const quick = readAccess(limitedSlugs, slug);
const read: Access = (args) => (useOldRule ? everyRecordTheUserMayRead(args.req) : quick(args));

describe('who can read a mention', () => {
  const random = seededRandom(31);
  const { int, pick } = random;
  let dir: string;
  let frogbot: FrogBot;
  let seeded: Awaited<ReturnType<typeof seedLimited>>;
  let made = 0;

  const execute = (sql: string) =>
    (
      frogbot.db as unknown as {
        client: { execute: (sql: string) => Promise<{ rows: unknown[] }> };
      }
    ).client.execute(sql);

  const as = (user: null | SeededUser, locale = 'en') =>
    frogbot.createRequest({ locale, user: user && { ...user, collection: 'users' } });

  const mention = async (source: LimitedRecord, data: Record<string, unknown> = {}) => {
    const target = pick(seeded.records);
    const chipId = `chip-${made++}`;

    await frogbot.create({
      collection: slug,
      data: {
        chipId,
        fieldPath: 'body',
        key: chipId,
        removed: int(6) === 0,
        source: { relationTo: source.slug, value: source.id },
        target: { relationTo: target.slug, value: target.id },
        trashed: int(6) === 0,
        ...data,
      },
      overrideAccess: true,
    });
  };

  const ask = async (old: boolean, user: null | SeededUser, where?: Where, locale?: string) => {
    useOldRule = old;

    const args = { collection: slug, overrideAccess: false, where } as const;

    try {
      const { docs } = await frogbot.find({
        ...args,
        depth: 0,
        pagination: false,
        req: await as(user, locale),
        sort: 'id',
      });

      const { totalDocs } = await frogbot.count({ ...args, req: await as(user, locale) });

      return { ids: docs.map(({ id }) => id), totalDocs };
    } catch (error) {
      return { error: (error as Error).message };
    } finally {
      useOldRule = false;
    }
  };

  const statements = async (run: () => Promise<unknown>) => {
    const { client } = frogbot.db as unknown as {
      client: { execute: (...args: unknown[]) => Promise<{ rows: unknown[] }> };
    };

    const original = client.execute;
    let rows = 0;

    client.execute = async (...args) => {
      const result = await original.apply(client, args);

      rows += result.rows.length;

      return result;
    };

    try {
      await run();
    } finally {
      client.execute = original;
    }

    return rows;
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'frogbot-mentions-access-'));

    const config = await buildConfig({
      secret: 'test-secret',
      collections: limitedCollections('read', [
        { name: 'body', type: 'richText' },
        mentionedInField(),
      ]),
      db: sqliteAdapter({ client: { url: `file:${join(dir, 'test.db')}` } }),
      editor: lexicalEditor(),
      plugins: [mentionsPlugin({ overrides: { slug, access: { read } } })],
      localization: { defaultLocale: 'en', locales: ['en', 'de'] },
      typescript: { autoGenerate: false },
    });

    frogbot = await new FrogBot().init({ config });
    seeded = await seedLimited(frogbot, random, 10);
  }, 120_000);

  afterAll(async () => {
    await frogbot?.destroy();
    await rm(dir, { force: true, recursive: true });
  });

  it('shows nobody a mention when no record with one is theirs', async () => {
    for (const record of seeded.records) {
      if (record.slug === 'own-notes') await mention(record);
    }

    const loner = seeded.users[3];

    expect(await ask(false, loner)).toEqual({ ids: [], totalDocs: 0 });
    expect(JSON.stringify(await quick({ req: await as(loner), slug }))).not.toContain(
      '"source.value":{"in":[]}',
    );
  });

  it('answers every person as the rule that lists every readable record does', async () => {
    let seen = 0;

    for (let index = 0; index < 120; index++) await mention(pick(seeded.records));

    for (let round = 0; round < 160; round++) {
      if (round % 4 === 0) await shakeLimited(frogbot, random, seeded);
      if (round % 8 === 0) await mention(pick(seeded.records));

      const user = round % 20 === 0 ? null : pick(seeded.users);
      const { id, slug: source } = pick(seeded.records);
      const where = pick<undefined | Where>([
        undefined,
        { 'source.relationTo': { equals: source } },
        { source: { equals: { relationTo: source, value: id } } },
        { or: [{ 'target.relationTo': { equals: source } }, { chipId: { contains: '1' } }] },
        { removed: { equals: true } },
        { createdAt: { less_than: '2999-01-01T00:00:00.000Z' } },
      ]);

      const old = await ask(true, user, where);

      expect({ round, ...(await ask(false, user, where)) }).toEqual({ round, ...old });

      seen += old.totalDocs ?? 0;
    }

    expect(seen).toBeGreaterThan(1000);
  }, 120_000);

  it('lists the same "Mentioned in" rows, for a record that limits its readers too', async () => {
    const list = async (old: boolean, user: SeededUser) => {
      useOldRule = old;

      const lists: unknown[] = [];

      for (const collection of limitedSlugs) {
        const { docs } = await frogbot.find({
          collection,
          depth: 0,
          disableErrors: true,
          joins: { mentionedIn: { limit: 0, sort: 'id' } },
          overrideAccess: false,
          pagination: false,
          req: await as(user),
          sort: 'id',
        });

        lists.push(...docs.map(({ id, mentionedIn }) => ({ id, mentionedIn })));
      }

      useOldRule = false;

      return lists;
    };

    for (const user of seeded.users) {
      expect(await list(false, user)).toEqual(await list(true, user));
    }
  }, 60_000);

  it.each([{ hidden: true }, { access: { read: () => false } }])(
    'answers the same when the app keeps `source` from its readers, with %j',
    async (change) => {
      const { flattenedFields } = frogbot.collections[slug].config;
      const source = flattenedFields.find(({ name }) => name === 'source')!;
      const { access, hidden } = source;
      const [ana] = seeded.users;

      Object.assign(source, change);

      const [old, now] = [await ask(true, ana), await ask(false, ana)];

      Object.assign(source, { access, hidden });

      expect(now).toEqual(old);
      expect(old.totalDocs).toBeGreaterThan(0);
    },
    30_000,
  );

  it('answers the same when an app hook changes what mentions look like', async () => {
    const { hooks } = frogbot.collections[slug].config;
    const { afterRead } = hooks;
    const [ana] = seeded.users;

    hooks.afterRead = [({ doc }) => ({ id: (doc as { id: number }).id })];

    const [old, now] = [await ask(true, ana), await ask(false, ana)];

    hooks.afterRead = afterRead;

    expect(now).toEqual(old);
    expect(old.totalDocs).toBeGreaterThan(0);
  }, 30_000);

  it('answers the same under random rules, over nested, localized and related fields', async () => {
    const mixed = seeded.records.filter((record) => record.slug === 'mixed');
    const where: Where = { 'source.relationTo': { equals: 'mixed' } };
    const sizes = new Set<number | undefined>();

    for (const record of mixed.slice(1)) await mention(record);

    for (let round = 0; round < 150; round++) {
      if (round % 5 === 0) await shakeLimited(frogbot, random, { ...seeded, records: mixed });

      const rule = shakeRule({ random, ...seeded });
      const user = pick(seeded.users);
      const locale = pick(['en', 'de', 'all']);
      const old = await ask(true, user, where, locale);
      const now = await ask(false, user, where, locale);

      expect(old.error).toBeUndefined();
      expect({ locale, rule, round, ...now }).toEqual({ locale, rule, round, ...old });

      sizes.add(old.totalDocs);
    }

    expect(sizes.size).toBeGreaterThan(4);
  }, 120_000);

  it('reads few rows for a person with 40,000 records, and few mentions', async () => {
    const loner = seeded.users[3];

    await execute(
      `insert into own_notes (id, owner_id) with recursive n(i) as (select 1 union all select i + 1 from n where i < 40000) select i + 1000, ${loner.id} from n`,
    );

    await mention({ id: 41_000, slug: 'own-notes' }, { removed: false, trashed: false });

    const rows = await statements(async () =>
      expect(await ask(false, loner, ownNotes)).toMatchObject({ totalDocs: 1 }),
    );

    expect(rows).toBeLessThan(1000);
  }, 60_000);

  it('checks 35,000 records with mentions in pages, and shows a person only their own', async () => {
    const [ana, sam] = seeded.users;
    const numbers =
      'with recursive n(i) as (select 100001 union all select i + 1 from n where i < 135000)';

    await execute(
      `insert into chips (id, field_path, chip_id, key, removed, trashed) ${numbers} select i, 'body', 'bulk-' || i, 'bulk-' || i, false, false from n`,
    );

    await execute(
      `insert into chips_rels (parent_id, path, own_notes_id) ${numbers} select i, 'source', i - 99000 from n`,
    );

    await execute(
      `update own_notes set owner_id = case when id % 50 = 0 then ${ana.id} else ${sam.id} end where id in (select own_notes_id from chips_rels where path = 'source')`,
    );

    const { rows } = await execute(
      `select count(*) total from chips c join chips_rels r on r.parent_id = c.id and r.path = 'source' join own_notes n on n.id = r.own_notes_id where n.owner_id = ${ana.id} and not c.removed and not c.trashed`,
    );

    const { total } = rows[0] as { total: number };

    expect(await ask(false, ana, ownNotes)).toMatchObject({ totalDocs: total });
    expect(total).toBeGreaterThan(700);

    const few = await ask(false, seeded.users[2], ownNotes);

    expect(few).toEqual(await ask(true, seeded.users[2], ownNotes));
    expect(few.error).toBeUndefined();
  }, 120_000);
});

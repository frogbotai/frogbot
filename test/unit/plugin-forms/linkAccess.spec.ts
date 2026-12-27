import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { type Access, buildConfig, type FrogBotRequest, type Where } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { formsPlugin } from '../../../packages/plugins/plugin-forms/src/index.js';
import {
  FORM_LINKS_SLUG,
  linksAccess,
} from '../../../packages/plugins/plugin-forms/src/links/access.js';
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

const ownNotes: Where = { collection: { equals: 'own-notes' } };
const strays = ['gone', '05', '1.5', '999999999999', "' or 1=1 --"];

let useOldRule = false;

async function everyRecordTheUserMayUpdate(req: FrogBotRequest): Promise<false | Where> {
  const or: Where[] = [];

  for (const slug of limitedSlugs) {
    const rule = await req.frogbot.collections[slug].config.access.update({ req, slug });
    const own: Where = { collection: { equals: slug } };

    if (rule === true) or.push(own);
    if (!rule || rule === true) continue;

    const { docs } = await req.frogbot.find({
      collection: slug,
      depth: 0,
      overrideAccess: true,
      pagination: false,
      req,
      select: {},
      where: rule,
    });

    if (docs.length) {
      or.push({ and: [own, { recordId: { in: docs.map(({ id }) => String(id)) } }] });
    }
  }

  return or.length ? { or } : false;
}

const quick = linksAccess(limitedSlugs);
const manage: Access = (args) => (useOldRule ? everyRecordTheUserMayUpdate(args.req) : quick(args));

describe('who can manage a form link', () => {
  const random = seededRandom(47);
  const { int, pick } = random;
  let dir: string;
  let form: number | string;
  let frogbot: FrogBot;
  let made = 0;
  let seeded: Awaited<ReturnType<typeof seedLimited>>;

  const client = () =>
    (
      frogbot.db as unknown as {
        client: { execute: (...args: unknown[]) => Promise<{ rows: unknown[] }> };
      }
    ).client;

  const as = (user: null | SeededUser, locale = 'en') =>
    frogbot.createRequest({ locale, user: user && { ...user, collection: 'users' } });

  const link = ({ id, slug }: LimitedRecord) =>
    frogbot.db.create({
      collection: FORM_LINKS_SLUG,
      data: {
        collection: slug,
        expiresAt: '2999-01-01T00:00:00.000Z',
        form,
        recordId: String(id),
        submissions: 0,
        tokenHash: `hash-${made++}`,
      },
    });

  const ask = async (old: boolean, user: null | SeededUser, where?: Where, locale?: string) => {
    useOldRule = old;

    const args = { collection: FORM_LINKS_SLUG, overrideAccess: false, where } as const;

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
    const database = client();
    const original = database.execute;
    let rows = 0;

    database.execute = async (...args) => {
      const result = await original.apply(database, args);

      rows += result.rows.length;

      return result;
    };

    try {
      await run();
    } finally {
      database.execute = original;
    }

    return rows;
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'frogbot-link-access-'));

    const config = await buildConfig({
      secret: 'test-secret',
      collections: limitedCollections('update', []),
      db: sqliteAdapter({ client: { url: `file:${join(dir, 'test.db')}` } }),
      plugins: [
        formsPlugin({
          collections: limitedSlugs,
          formLinkOverrides: { access: { read: manage, update: manage, delete: manage } },
        }),
      ],
      localization: { defaultLocale: 'en', locales: ['en', 'de'] },
      typescript: { autoGenerate: false },
    });

    frogbot = await new FrogBot().init({ config });
    seeded = await seedLimited(frogbot, random, 10);

    const { id } = await frogbot.db.create({
      collection: 'forms',
      data: { collection: 'open', mode: 'update', slug: 'form', title: 'Form' },
    });

    form = id;
  }, 120_000);

  afterAll(async () => {
    await frogbot?.destroy();
    await rm(dir, { force: true, recursive: true });
  });

  it('answers an empty list, not an error, to a person whose records have no links yet', async () => {
    const [ana] = seeded.users;

    expect(await ask(false, ana, ownNotes)).toEqual({ ids: [], totalDocs: 0 });
    expect(await ask(false, ana)).toEqual(await ask(true, ana));
  });

  it('answers every person as the rule that lists every record they may update does', async () => {
    let seen = 0;

    for (let index = 0; index < 120; index++) {
      const record = pick(seeded.records);

      await link(index % 8 ? record : { id: pick(strays), slug: record.slug });
    }

    for (let round = 0; round < 200; round++) {
      if (round % 4 === 0) await shakeLimited(frogbot, random, seeded);
      if (round % 8 === 0) await link(pick(seeded.records));

      const user = round % 20 === 0 ? null : pick(seeded.users);
      const { id, slug } = pick(seeded.records);
      const where = pick<undefined | Where>([
        undefined,
        { collection: { equals: slug } },
        { recordId: { equals: String(id) } },
        { recordId: { in: strays } },
        { or: [{ recordId: { not_equals: String(id) } }, { collection: { equals: slug } }] },
        { id: { greater_than: int(100) } },
      ]);

      const old = await ask(true, user, where);

      expect({ round, ...(await ask(false, user, where)) }).toEqual({ round, ...old });

      seen += old.totalDocs ?? 0;
    }

    expect(seen).toBeGreaterThan(1000);
  }, 120_000);

  it.each([[['own-notes']], [['own-notes', 'coded']], [['closed']], [['listed', 'drafts']]])(
    'gives or refuses the permission as before, with and without links, on %j',
    async (slugs) => {
      const stored = (await frogbot.find({ collection: FORM_LINKS_SLUG, overrideAccess: true }))
        .totalDocs;

      expect(stored).toBeGreaterThan(0);

      for (const user of seeded.users) {
        const req = await as(user);
        const answer = await linksAccess(slugs)({ req, slug: FORM_LINKS_SLUG });
        const may = await Promise.all(
          slugs.map(async (slug) => {
            const rule = await req.frogbot.collections[slug].config.access.update({ req, slug });
            const { totalDocs } = await frogbot.count({
              collection: slug,
              overrideAccess: true,
              where: typeof rule === 'object' ? rule : { id: { exists: rule } },
            });

            return totalDocs > 0;
          }),
        );

        expect(Boolean(answer)).toBe(may.includes(true));
      }
    },
  );

  it('answers the same when the app keeps `recordId` from its readers', async () => {
    const { flattenedFields } = frogbot.collections[FORM_LINKS_SLUG].config;
    const recordId = flattenedFields.find(({ name }) => name === 'recordId')!;
    const { access } = recordId;

    recordId.access = { ...access, read: () => false };

    const [ana] = seeded.users;
    const old = await ask(true, ana);

    expect(await ask(false, ana)).toEqual(old);
    expect(old.totalDocs).toBeGreaterThan(0);

    recordId.access = access;
  });

  it('answers the same under random rules, over nested, localized and related fields', async () => {
    const mixed = seeded.records.filter((record) => record.slug === 'mixed');
    const where: Where = { collection: { equals: 'mixed' } };
    const sizes = new Set<number | undefined>();

    for (const record of mixed.slice(1)) await link(record);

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

  it('reads few rows for a person with 40,000 records, and few links', async () => {
    const loner = seeded.users[3];

    await client().execute(
      `insert into own_notes (id, owner_id) with recursive n(i) as (select 1 union all select i + 1 from n where i < 40000) select i + 1000, ${loner.id} from n`,
    );

    await link({ id: 41_000, slug: 'own-notes' });

    const rows = await statements(async () =>
      expect(await ask(false, loner)).toMatchObject({
        totalDocs:
          ((await ask(false, loner, { collection: { not_equals: 'own-notes' } })).totalDocs ?? 0) +
          1,
      }),
    );

    expect(rows).toBeLessThan(2000);
  }, 60_000);

  it('checks 35,000 records with links in pages, and shows a person only their own', async () => {
    const [ana, sam, kim] = seeded.users;

    await client().execute(
      `insert into form_links (id, collection, record_id, form_id, token_hash, expires_at) with recursive n(i) as (select 1 union all select i + 1 from n where i < 35000) select i + 100000, 'own-notes', i + 1000, ${form}, 'bulk-' || i, '2999-01-01' from n`,
    );

    await client().execute(
      `update own_notes set owner_id = case when id % 2 = 1 then ${ana.id} else ${sam.id} end where id > 1000`,
    );

    const { rows } = await client().execute(
      `select count(*) total from form_links l join own_notes n on cast(n.id as text) = l.record_id where l.collection = 'own-notes' and n.owner_id = ${ana.id}`,
    );

    const { total } = rows[0] as { total: number };

    expect(await ask(false, ana, ownNotes)).toMatchObject({ totalDocs: total });
    expect(total).toBeGreaterThan(17_000);

    const few = await ask(false, kim, ownNotes);

    expect(few).toEqual(await ask(true, kim, ownNotes));
    expect(few.error).toBeUndefined();
  }, 120_000);
});

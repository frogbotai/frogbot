import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { postgresAdapter } from '@frogbotai/db-postgres';
import { sqliteAdapter } from '@frogbotai/db-sqlite';
import type { FrogBotConfig } from 'frogbot';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { rewriteMigrationFile } from '../../packages/frogbot/src/bin/migrationFile.js';
import { createPostgresDatabase } from '../__helpers/shared/db/postgres.js';
import {
  collections,
  credentials,
  dealData,
  toLegacyPostgres,
  toLegacySQLite,
} from './legacyRowIDs.js';
import { startApp, sync, syncPostgres } from './shared.js';

const adapterName = process.env.FROGBOT_DATABASE === 'postgres' ? 'postgres' : 'sqlite';
const migrationDir = fileURLToPath(new URL(`./migrations-row-ids-${adapterName}`, import.meta.url));
const upgrade = createRequire(import.meta.url).resolve('frogbot/migrations/upgrade-0.45');

const upstream = (adapter: string) =>
  pathToFileURL(
    createRequire(new URL(`../../packages/${adapter}/package.json`, import.meta.url)).resolve(
      `@payloadcms/${adapter}`,
    ),
  ).href;

type Deal = { items: unknown[]; layout: { id: string }[] };

type Database = {
  legacy: () => Promise<{ target: string; deal: Deal }>;
  adapter: (target: string, migrations?: boolean) => FrogBotConfig['db'];
  sync: (target: string) => ReturnType<typeof sync>;
};

describe(`array and block row IDs from before 0.45: ${adapterName}`, () => {
  const dropDatabase = process.env.PAYLOAD_DROP_DATABASE;
  const cleanup: (() => Promise<void>)[] = [];
  const opened: { close: () => Promise<void> }[] = [];
  let dir: string;
  let database: Database;

  async function seed(db: FrogBotConfig['db']): Promise<Deal> {
    const app = await startApp(db, collections);

    try {
      await app.payload.create({ collection: 'users', data: credentials, overrideAccess: true });
      await app.payload.login({ collection: 'users', data: credentials, overrideAccess: true });

      return (await app.payload.create({
        collection: 'deals',
        data: dealData,
        overrideAccess: true,
      })) as unknown as Deal;
    } finally {
      await app.close();
    }
  }

  const sqlite: Database = {
    async legacy() {
      const target = join(dir, `${crypto.randomUUID()}.db`);
      const deal = await seed(sqlite.adapter(target));

      toLegacySQLite(target);

      return { target, deal };
    },
    adapter: (target, migrations) =>
      sqliteAdapter({
        client: { url: `file:${target}` },
        ...(migrations && { push: false, migrationDir }),
      }),
    sync: (target) => sync(target, collections),
  };

  const postgres: Database = {
    async legacy() {
      const created = await createPostgresDatabase('row_ids');
      const target = created.url.toString();

      cleanup.push(() => created.drop());

      const deal = await seed(postgres.adapter(target));

      await toLegacyPostgres(target);

      return { target, deal };
    },
    adapter: (target, migrations) =>
      postgresAdapter({
        pool: { connectionString: target },
        ...(migrations && { push: false, migrationDir }),
      }),
    sync: (target) => syncPostgres(target, collections),
  };

  beforeAll(async () => {
    delete process.env.PAYLOAD_DROP_DATABASE;
    process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true';
    dir = await mkdtemp(join(tmpdir(), 'frogbot-row-ids-'));
    database = adapterName === 'postgres' ? postgres : sqlite;
  });

  afterEach(async () => {
    for (const app of opened.splice(0)) await app.close();
  });

  afterAll(async () => {
    delete process.env.PAYLOAD_FORCE_DRIZZLE_PUSH;
    if (dropDatabase !== undefined) process.env.PAYLOAD_DROP_DATABASE = dropDatabase;

    for (const drop of cleanup) await drop();

    await rm(dir, { recursive: true, force: true });
    await rm(migrationDir, { recursive: true, force: true });
  });

  async function expectConverted(target: string, deal: Deal, migrations = false) {
    const app = await startApp(database.adapter(target, migrations), collections);

    try {
      await expect(
        app.payload.login({ collection: 'users', data: credentials, overrideAccess: true }),
      ).resolves.toMatchObject({ token: expect.any(String) });

      const { docs } = await app.payload.find({ collection: 'deals', overrideAccess: true });

      expect(docs[0].items).toEqual(deal.items);
      expect(docs[0].layout[0]).toMatchObject({ id: deal.layout[0].id, text: 'Ship it' });
    } finally {
      await app.close();
    }
  }

  it('converts on `frogbot up`, keeps every row and its public ID, and the owner can sign in', async () => {
    const { target, deal } = await database.legacy();

    expect(await database.sync(target)).toMatchObject({ ok: true });

    await expectConverted(target, deal);
  });

  it('converts in dev, keeps every row and its public ID, and the owner can sign in', async () => {
    const { target, deal } = await database.legacy();

    await expectConverted(target, deal);
  });

  it('converts with `migrate:create upgrade --file frogbot/migrations/upgrade-0.45` on an app with no migrations yet, and the next migration is empty', async () => {
    const { target, deal } = await database.legacy();
    const app = await startApp(database.adapter(target, true), collections);
    const { db } = app.payload;

    opened.push(app);

    const created = await db.createMigration({
      file: upgrade,
      migrationName: 'upgrade',
      payload: app.payload,
    });

    await rewriteMigrationFile(created!.path!);

    for (const file of (await readdir(migrationDir)).filter((name) => name.endsWith('.ts'))) {
      const path = join(migrationDir, file);
      const source = await readFile(path, 'utf8');

      await writeFile(
        path,
        source.replace(
          /import \{([^}]*)\} from '@frogbotai\/(db-(?:sqlite|postgres))'/,
          (_, names: string, adapter: string) =>
            `import {${names.replace(/(?<!type )\b(Migrate(?:Down|Up)Args)\b/g, 'type $1')}} from '${upstream(adapter)}'`,
        ),
      );
    }

    expect(await readFile(created!.path!, 'utf8')).toContain(
      "import { migrateSQLRowIDs } from 'frogbot/migrations'",
    );

    await db.migrate();

    expect(
      await db.createMigration({
        migrationName: 'schema',
        payload: app.payload,
        skipEmpty: true,
      }),
    ).toMatchObject({ created: false });

    await expectConverted(target, deal, true);
  });
});

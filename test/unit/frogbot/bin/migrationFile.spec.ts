import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  rewriteMigrationFile,
  toFrogBotMigration,
  toPayloadPredefined,
} from '../../../../packages/frogbot/src/bin/migrationFile.js';

const drizzle = (
  packageName: string,
) => `import { MigrateUpArgs, MigrateDownArgs, sql } from '${packageName}'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql\`CREATE TABLE \\\`payload_kv\\\` (\\\`id\\\` integer PRIMARY KEY NOT NULL);\`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql\`DROP TABLE \\\`payload_kv\\\`;\`)
}
`;

const mongo = `import {
  MigrateDownArgs,
  MigrateUpArgs,
} from '@payloadcms/db-mongodb'

export async function up({ payload, req, session }: MigrateUpArgs): Promise<void> {
  // Migration code
}

export async function down({ payload, req, session }: MigrateDownArgs): Promise<void> {
  // Migration code
}
`;

describe('toFrogBotMigration', () => {
  it('drops payload from a SQL migration and keeps its statements', () => {
    const source = toFrogBotMigration(drizzle('@frogbotai/db-sqlite'));

    expect(source).toContain('export async function up({ db, req }: MigrateUpArgs)');
    expect(source).toContain('export async function down({ db, req }: MigrateDownArgs)');
    expect(source).toContain("from '@frogbotai/db-sqlite'");
    expect(source).toContain('CREATE TABLE \\`payload_kv\\`');
    expect(source).not.toMatch(/\bpayload\b/);
  });

  it.each(['db-postgres', 'db-vercel-postgres', 'db-d1-sqlite'])(
    'imports %s from @frogbotai',
    (adapter) => {
      expect(toFrogBotMigration(drizzle(`@payloadcms/${adapter}`))).toContain(
        `import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/${adapter}'`,
      );
    },
  );

  it('gives a MongoDB migration { req } from @frogbotai/db-mongodb', () => {
    const source = toFrogBotMigration(mongo);

    expect(source).toContain('export async function up({ req }: MigrateUpArgs)');
    expect(source).toContain('export async function down({ req }: MigrateDownArgs)');
    expect(source).toContain("} from '@frogbotai/db-mongodb'");
    expect(source).not.toMatch(/payload/);
  });

  it('leaves a migration already in FrogBot shape unchanged', () => {
    const source = toFrogBotMigration(drizzle('@frogbotai/db-sqlite'));

    expect(toFrogBotMigration(source)).toBe(source);
  });
});

describe('rewriteMigrationFile', () => {
  let directory: string | undefined;

  afterEach(async () => {
    if (directory) await rm(directory, { force: true, recursive: true });

    directory = undefined;
  });

  it('rewrites the generated file in place', async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'frogbot-migration-'));
    const file = path.join(directory, '20260101_000000_init.ts');

    await writeFile(file, drizzle('@frogbotai/db-sqlite'));
    await rewriteMigrationFile(file);

    expect(await readFile(file, 'utf8')).toBe(toFrogBotMigration(drizzle('@frogbotai/db-sqlite')));
  });
});

describe('toPayloadPredefined', () => {
  it.each(['db-postgres', 'db-vercel-postgres', 'db-sqlite', 'db-d1-sqlite'])(
    'loads the %s row ID conversion from the Payload adapter',
    (adapter) => {
      expect(toPayloadPredefined(`@frogbotai/${adapter}/row-ids`)).toBe(
        `@payloadcms/${adapter}/row-ids`,
      );
    },
  );

  it('refuses Payload predefined migrations, which take a payload argument', () => {
    expect(() => toPayloadPredefined('@payloadcms/db-postgres/row-ids')).toThrow(
      "migrate:create can't use @payloadcms/db-postgres/row-ids",
    );
  });

  it.each([
    undefined,
    'add_tags',
    'frogbot/migrations/upgrade-0.34',
    '@frogbotai/db-mongodb/row-ids',
  ])('leaves %j to Payload as given', (importPath) => {
    expect(toPayloadPredefined(importPath)).toBeUndefined();
  });

  it('imports the row ID helper from the @frogbotai adapter', () => {
    const generated = `import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'
import { migrateSQLRowIDs } from '@payloadcms/db-postgres/migration-utils'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await migrateSQLRowIDs({ db, plan: {} })
}
`;

    expect(toFrogBotMigration(generated))
      .toBe(`import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres'
import { migrateSQLRowIDs } from '@frogbotai/db-postgres/migration-utils'

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await migrateSQLRowIDs({ db, plan: {} })
}
`);
  });
});

import { DatabaseSync } from 'node:sqlite';

import type { CollectionConfig } from 'frogbot';

import { createPostgresClient, type PostgresClient } from '../__helpers/shared/db/postgres.js';

/** A sign-in collection, and deals with a nested array and a block: every kind of row table. */
export const collections: CollectionConfig[] = [
  { slug: 'users', auth: true, fields: [] },
  {
    slug: 'deals',
    fields: [
      {
        name: 'items',
        type: 'array',
        fields: [
          { name: 'label', type: 'text' },
          { name: 'notes', type: 'array', fields: [{ name: 'body', type: 'text' }] },
        ],
      },
      {
        name: 'layout',
        type: 'blocks',
        blocks: [{ slug: 'quote', fields: [{ name: 'text', type: 'text' }] }],
      },
    ],
  },
];

export const credentials = { email: 'owner@example.com', password: 'row-ids-password' };

export const dealData = {
  items: [
    { label: 'First', notes: [{ body: 'a' }, { body: 'b' }] },
    { label: 'Second', notes: [{ body: 'c' }] },
  ],
  layout: [{ blockType: 'quote', text: 'Ship it' }],
};

type Row = { name: string; sql: string };

/**
 * Rebuilds every array and block table the way Payload 4.0.0-beta.13 and earlier laid it out: the
 * public row ID is the `id` key, there's no `_uuid`, and a nested row's `_parent_id` holds its parent's
 * public row ID.
 */
export function toLegacySQLite(db: string): void {
  const conn = new DatabaseSync(db);
  const all = <T>(sql: string) => conn.prepare(sql).all() as T[];

  try {
    const rowTables = all<Row>(`SELECT name, sql FROM sqlite_master WHERE type = 'table'`).filter(
      ({ name }) =>
        all<{ name: string }>(`PRAGMA table_info(${name})`).some((c) => c.name === '_uuid'),
    );

    const isRowTable = new Set(rowTables.map(({ name }) => name));

    conn.exec('PRAGMA foreign_keys=OFF');

    for (const { name, sql } of rowTables) {
      const parent = /FOREIGN KEY \(`_parent_id`\) REFERENCES `(\w+)`/.exec(sql)?.[1] ?? '';
      const nested = isRowTable.has(parent);
      const legacy = sql
        .replace(`CREATE TABLE \`${name}\``, `CREATE TABLE \`__legacy_${name}\``)
        .replace('`id` integer PRIMARY KEY NOT NULL', '`id` text PRIMARY KEY NOT NULL')
        .replace(/\n\t`_uuid` text( NOT NULL)?,/, '')
        .replace(nested ? '`_parent_id` integer NOT NULL' : /^$/, '`_parent_id` text NOT NULL');

      const kept = all<{ name: string }>(`PRAGMA table_info(${name})`)
        .map((column) => column.name)
        .filter((column) => !['id', '_uuid', '_parent_id'].includes(column));

      const parentID = nested
        ? `(SELECT p._uuid FROM \`${parent}\` p WHERE p.id = t._parent_id)`
        : 't._parent_id';

      conn.exec(legacy);

      conn.exec(
        `INSERT INTO \`__legacy_${name}\` (id, _parent_id, ${kept.join(', ')}) SELECT coalesce(t._uuid, 'row-' || t.id), ${parentID}, ${kept.map((c) => `t.\`${c}\``).join(', ')} FROM \`${name}\` t`,
      );
    }

    for (const { name } of rowTables) {
      conn.exec(`DROP TABLE \`${name}\``);
      conn.exec(`ALTER TABLE \`__legacy_${name}\` RENAME TO \`${name}\``);
    }
  } finally {
    conn.close();
  }
}

/**
 * The same old layout on Postgres: `id` is the varchar public row ID, and nested rows point at it. It
 * also drops the dev-mode row Payload's push records, which `frogbot up` never writes and `migrate` asks about.
 */
export async function toLegacyPostgres(url: string): Promise<void> {
  const client = createPostgresClient(url);
  const sql: PostgresClient['query'] = (text, values) => client.query(text, values);

  await client.connect();

  try {
    const rowTables = (
      await sql<{ table: string }>(
        `SELECT table_name AS "table" FROM information_schema.columns WHERE table_schema = 'public' AND column_name = '_uuid'`,
      )
    ).rows.map(({ table }) => table);

    const parents = new Map<string, { name: string; parent: string }>();

    for (const table of rowTables) {
      const { rows } = await sql<{ name: string; parent: string }>(
        `SELECT conname AS name, confrelid::regclass::text AS parent FROM pg_constraint WHERE conrelid = $1::regclass AND contype = 'f'`,
        [table],
      );

      if (rows[0] && rowTables.includes(rows[0].parent)) parents.set(table, rows[0]);
    }

    for (const [table, { name, parent }] of parents) {
      await sql(`ALTER TABLE "${table}" DROP CONSTRAINT "${name}"`);
      await sql(`ALTER TABLE "${table}" ADD COLUMN "__parent" varchar`);

      await sql(
        `UPDATE "${table}" t SET "__parent" = p._uuid FROM "${parent}" p WHERE p.id = t._parent_id`,
      );

      await sql(`ALTER TABLE "${table}" DROP COLUMN "_parent_id"`);
      await sql(`ALTER TABLE "${table}" RENAME COLUMN "__parent" TO "_parent_id"`);
      await sql(`ALTER TABLE "${table}" ALTER COLUMN "_parent_id" SET NOT NULL`);
    }

    for (const table of rowTables) {
      const indexes = await sql<{ name: string }>(
        `SELECT indexname AS name FROM pg_indexes WHERE tablename = $1 AND indexdef LIKE '%_uuid%'`,
        [table],
      );

      for (const { name } of indexes.rows) await sql(`DROP INDEX "${name}"`);

      await sql(`ALTER TABLE "${table}" DROP CONSTRAINT "${table}_pkey"`);
      await sql(`ALTER TABLE "${table}" ALTER COLUMN id DROP DEFAULT`);

      await sql(
        `ALTER TABLE "${table}" ALTER COLUMN id TYPE varchar USING coalesce(_uuid, 'row-' || id)`,
      );

      await sql(`ALTER TABLE "${table}" DROP COLUMN _uuid`);
      await sql(`ALTER TABLE "${table}" ADD PRIMARY KEY (id)`);
    }

    for (const [table, { name, parent }] of parents) {
      await sql(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" FOREIGN KEY ("_parent_id") REFERENCES "${parent}"(id) ON DELETE CASCADE`,
      );
    }

    await sql(`DELETE FROM payload_migrations WHERE batch = -1`);
  } finally {
    await client.end();
  }
}

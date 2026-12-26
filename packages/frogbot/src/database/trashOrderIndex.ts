import { buildIndexName } from '@payloadcms/drizzle';
import type { BaseDatabaseAdapter } from 'payload';
import toSnakeCase from 'to-snake-case';

import { assertSQLiteAdapter } from './guards.js';

/**
 * Indexes the manual order of the records outside the trash on SQLite, so a page of them needs no sort;
 * Postgres walks the `_order` index already. The name holds the table's, unlike a compound index in the
 * config, so adding a collection never renames it, unless two table names share their first 56 characters.
 */
export function installTrashOrderIndex(database: BaseDatabaseAdapter): void {
  if (database.name !== 'sqlite') return;

  const adapter = assertSQLiteAdapter(database, 'Trash order index');

  adapter.beforeSchemaInit.push(({ schema }) => {
    for (const { orderable, slug, trash } of adapter.payload.config.collections) {
      const table = adapter.rawTables[adapter.tableNameMap.get(toSnakeCase(slug)) ?? ''];

      if (!orderable || !trash || !table) continue;

      const name = buildIndexName({ adapter, name: `${table.name}_deleted_at_order` });

      table.indexes = { ...table.indexes, [name]: { name, on: ['deletedAt', '_order'] } };
    }

    return schema;
  });
}

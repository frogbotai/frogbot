import { sql } from 'drizzle-orm';

import type { SearchReadiness } from '../../../database/types.js';
import { searchNotReady } from '../../errors.js';
import { assertSQLiteSearchAdapter, getSearchDatabase } from './guards.js';
import { buildSearchObjects } from './schema/buildSearchObjects.js';
import { getSearchTargets } from './schema/getSearchSchema.js';

export const readiness: SearchReadiness = async ({ collection, db, index, mode }) => {
  const adapter = assertSQLiteSearchAdapter(db);
  const targets = getSearchTargets({ adapter, collection, index });

  if (mode === 'vector' && !targets.some(({ vector }) => vector?.index)) return;

  const builds = targets.map((target) =>
    [false, true].map((onEverySave) => buildSearchObjects(target, { onEverySave })?.objects ?? []),
  );

  const names = builds.flatMap(([objects]) => objects.map(({ name }) => name));

  if (!names.length) return;

  const rows = await getSearchDatabase(adapter.drizzle).all<{ name: string; sql: string }>(
    sql`SELECT "name", "sql" FROM sqlite_master WHERE "name" IN (${sql.join(
      names.map((name) => sql`${name}`),
      sql`, `,
    )})`,
  );

  const built = new Map(rows.map((row) => [row.name, row.sql]));

  const isBuilt = builds.every((versions) =>
    versions.some((objects) => objects.every(({ name, sql: text }) => built.get(name) === text)),
  );

  if (!isBuilt) {
    throw searchNotReady(
      `Search index '${index.name}' in collection '${collection}' is not built for the current configuration. Run your migrations.`,
    );
  }
};

import type { BaseDatabaseAdapter } from 'payload';

import { installSQLJobOperations } from '../jobs/drizzle.js';
import { installMigrateRefresh } from './migrateRefresh.js';
import { installTrashOrderIndex } from './trashOrderIndex.js';

/** Gives an initialized SQL adapter what FrogBot adds to every one: its package name, job operations, `migrate:refresh` and, on SQLite, the trash order index. */
export function installSQLAdapter({
  adapter,
  packageName,
}: {
  adapter: BaseDatabaseAdapter;
  packageName: string;
}): void {
  adapter.packageName = packageName;

  installSQLJobOperations({ adapter });
  installMigrateRefresh(adapter);
  installTrashOrderIndex(adapter);
}

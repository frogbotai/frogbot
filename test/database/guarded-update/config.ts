import { sqliteAdapter } from '@frogbotai/db-sqlite';

import { buildTestConfig } from '../../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../../__helpers/shared/db/dbAdapters.js';
import { collections } from './shared.js';

const db =
  getCurrentDatabaseAdapter() === 'sqlite'
    ? sqliteAdapter({
        client: { url: process.env.SQLITE_URL || 'file:./guarded-update-payload.db' },
        transactionOptions: {},
      })
    : undefined;

export default buildTestConfig({
  collections,
  localization: { locales: ['en', 'es'], defaultLocale: 'en', fallback: true },
  ...(db && { db }),
});

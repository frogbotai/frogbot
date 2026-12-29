import os from 'node:os';
import path from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';

import { buildTestConfig } from '../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import { Quote } from './app/blocks.js';
import { Media, Orders, Pages } from './app/collections.js';

export const mediaDir = path.join(os.tmpdir(), `frogbot-public-api-media-${process.pid}`);

export default buildTestConfig({
  ...(getCurrentDatabaseAdapter() === 'sqlite'
    ? {
        db: sqliteAdapter({
          client: {
            url: process.env.SQLITE_URL || process.env.DATABASE_URL || 'file:./test-payload.db',
          },
          transactionOptions: {},
        }),
      }
    : {}),
  blocks: [Quote],
  collections: [Pages, { ...Media, upload: { staticDir: mediaDir } }, Orders],
  custom: { site: 'public-api' },
  serverURL: 'https://app.test',
});

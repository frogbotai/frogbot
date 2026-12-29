import type { PostgresAdapter } from '@frogbotai/db-postgres';
import { postgresAdapter } from '@frogbotai/db-postgres';
import { buildConfig } from 'frogbot';
import { FrogBot, getFrogBotPayload } from 'frogbot/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createPostgresDatabase } from '../__helpers/shared/db/postgres.js';

const lost = expect.stringContaining('Lost a Postgres connection: terminating connection');

describe.skipIf(process.env.FROGBOT_DATABASE !== 'postgres')('a closed Postgres connection', () => {
  let database: Awaited<ReturnType<typeof createPostgresDatabase>>;
  let frogbot: FrogBot;

  beforeAll(async () => {
    database = await createPostgresDatabase('connection_loss');

    frogbot = await new FrogBot().init({
      config: await buildConfig({
        secret: 'connection-loss-secret',
        db: postgresAdapter({ pool: { connectionString: database.url.toString() }, push: true }),
        collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
        typescript: { autoGenerate: false },
      }),
      disableOnInit: true,
    });
  });

  afterAll(async () => {
    await frogbot?.destroy();
    await database?.drop();
  });

  it('is logged and replaced, whether it was idle or in a transaction', async () => {
    const db = getFrogBotPayload(frogbot).db as unknown as PostgresAdapter;
    const warn = vi.spyOn(frogbot.logger, 'warn');
    const transaction = await db.beginTransaction();

    await Promise.all(
      [1, 2].map(() => frogbot.count({ collection: 'posts', overrideAccess: true })),
    );

    const open = db.pool.totalCount;

    expect(db.pool.idleCount).toBeGreaterThan(0);
    expect(open).toBeGreaterThan(db.pool.idleCount);

    await database.admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${database.name}'`,
    );

    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(open));

    expect(warn.mock.calls).toEqual(Array.from({ length: open }, () => [lost]));

    await db.rollbackTransaction(transaction!).catch(() => undefined);

    expect(await frogbot.count({ collection: 'posts', overrideAccess: true })).toMatchObject({
      totalDocs: 0,
    });
  });
});

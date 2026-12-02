import config from '@frogbot-config';
import type { MigrateDownArgs, MigrateUpArgs } from '@frogbotai/db-postgres';
import { getFrogBot } from 'frogbot';

import { migrations } from './migrations';

/**
 * Applies the checked-in migrations that haven't run yet, and returns whether they all succeeded.
 * They're passed in, not read from `src/migrations`, because the production image has no source
 * files. The database calls each one with `{ db, req }`, which its types leave as `unknown`.
 */
export async function runMigrations(): Promise<boolean> {
  try {
    const frogbot = await getFrogBot({ config });

    const result = await frogbot.db.migrate({
      shouldPrompt: false,
      migrations: migrations.map(({ name, up, down }) => ({
        name,
        up: (args) => up(args as MigrateUpArgs),
        down: (args) => down(args as MigrateDownArgs),
      })),
    });

    if (result?.cancelled) {
      console.error(
        '[gateway] Migrations not applied: this database was changed by `npm run dev` (a dev-mode row in payload_migrations). ' +
          'Point dev at its own database, or run `npm run migrate -- --yes` once to apply the migrations anyway.',
      );

      return false;
    }

    frogbot.logger.info('Migrations are up to date.');

    return true;
  } catch (error) {
    console.error('[gateway] Migrations failed:', error);

    return false;
  }
}

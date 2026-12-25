import type { Kept } from './reconcile.js';
import {
  isSQLiteAdapter,
  keepLive,
  keptSummary,
  pushAdditive,
  type SchemaAdapter,
  syncing,
} from './sync.js';

type Logger = {
  info: (message: string) => void;
  error: (message: string) => void;
};

type DevAdapter = SchemaAdapter & { payload: { logger: Logger } };

const isDevAdapter = (db: object): db is DevAdapter => isSQLiteAdapter(db) && 'payload' in db;

const kept = new WeakMap<object, Kept[]>();
const synced = new WeakMap<object, string>();
const reported = new Set<string>();

/** When Payload would push: outside production and outside the migrate commands. */
export const shouldSyncInDev = () =>
  process.env.NODE_ENV !== 'production' && process.env.PAYLOAD_MIGRATING !== 'true';

/**
 * Replaces Payload's dev push (`pushDevSchema`, which asks before dropping and needs a terminal) with the
 * sync `frogbot up` runs: the raw schema keeps every live table and column the code lacks.
 */
export function installDevSync(adapter: object): void {
  if (!isSQLiteAdapter(adapter)) return;

  keepLive(
    adapter,
    (found) => kept.set(adapter, found),
    () => shouldSyncInDev() && !syncing.has(adapter),
  );
}

/**
 * Pushes the reconciled schema on the open connection after Payload connects. A change that would lose
 * data is logged with the tables it leaves unchanged, and the app keeps starting; it never prompts.
 */
export async function syncInDev(adapter: object): Promise<void> {
  const hidden = kept.get(adapter);

  if (!hidden || !isDevAdapter(adapter) || !shouldSyncInDev() || syncing.has(adapter)) return;

  const schema = JSON.stringify(adapter.rawTables);

  if (synced.get(adapter) === schema) return;

  const { logger } = adapter.payload;

  for (const message of keptSummary(hidden)) {
    if (reported.has(message)) continue;

    reported.add(message);
    logger.info(`[db-sqlite] ${message}`);
  }

  const result = await pushAdditive(adapter, hidden);

  if (!result.ok) {
    const where = result.tables.length ? ` on ${result.tables.join(', ')}` : '';

    logger.error(
      `[db-sqlite] ${result.error} The app keeps running, but may fail${where} until the schema is fixed.`,
    );

    return;
  }

  synced.set(adapter, schema);

  if (result.applied.length) {
    logger.info(`[db-sqlite] Schema sync applied ${result.applied.length} statements.`);
  }
}

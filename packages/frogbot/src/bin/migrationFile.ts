import { readFile, writeFile } from 'node:fs/promises';

import { usageError } from './json.js';

const SIGNATURE = /(export async function (?:up|down)\(\{)([^}]*)(\}: Migrate(?:Up|Down)Args\))/g;

const ADAPTER_IMPORT = /from '@payloadcms\/(db-[\w-]+(?:\/migration-utils)?)'/g;

/**
 * Gives a generated migration FrogBot's shape: no `payload` argument, and no `session` (MongoDB's comes from
 * `migrationDatabase(req)`), with types from the `@frogbotai` adapter.
 */
export function toFrogBotMigration(source: string): string {
  return source
    .replace(SIGNATURE, (_, open: string, names: string, close: string) => {
      const kept = names
        .split(',')
        .map((name) => name.trim())
        .filter((name) => name && name !== 'payload' && name !== 'session');

      return `${open} ${kept.join(', ')} ${close}`;
    })
    .replace(ADAPTER_IMPORT, "from '@frogbotai/$1'");
}

const ROW_IDS = /^@frogbotai\/(db-(?:postgres|vercel-postgres|sqlite|d1-sqlite))\/row-ids$/;

/**
 * Resolves `migrate:create`'s predefined migration (from `--file`, or from the name when there's no
 * `--file`) to the path Payload loads. `@frogbotai/db-<sql adapter>/row-ids` is the SQL array and block
 * row ID conversion; its body uses only `db`. Payload's own predefined migrations (`@payloadcms/...`)
 * are refused: their bodies use a `payload` argument that FrogBot migrations don't get.
 */
export function toPayloadPredefined(importPath: string | undefined): string | undefined {
  const rowIDs = importPath && ROW_IDS.exec(importPath);

  if (rowIDs) return `@payloadcms/${rowIDs[1]}/row-ids`;

  if (!importPath?.startsWith('@payloadcms/')) return undefined;

  throw usageError(
    `[frogbot] migrate:create can't use ${importPath}: it's written for an argument FrogBot migrations don't get. ` +
      'Create the migration without --file and write it with { db, req }.',
  );
}

export async function rewriteMigrationFile(path: string): Promise<void> {
  await writeFile(path, toFrogBotMigration(await readFile(path, 'utf8')));
}

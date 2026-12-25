import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BasePayload, buildConfig, type Payload } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sqliteD1Adapter } from '../../../../packages/db-d1-sqlite/src/index.js';
import { postgresAdapter } from '../../../../packages/db-postgres/src/index.js';
import { sqliteAdapter } from '../../../../packages/db-sqlite/src/index.js';
import { vercelPostgresAdapter } from '../../../../packages/db-vercel-postgres/src/index.js';

vi.mock('frogbot/internal', () => import('../../../../packages/frogbot/src/exports/internal.js'));

describe.each([
  ['db-postgres', () => postgresAdapter({ pool: {} })],
  ['db-vercel-postgres', () => vercelPostgresAdapter({ pool: {} })],
  ['db-sqlite', () => sqliteAdapter({ client: { url: ':memory:' } })],
  ['db-d1-sqlite', () => sqliteD1Adapter({ binding: {} })],
])('%s', (folder, create) => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'frogbot-generated-schema-'));
  });

  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('generates a schema file whose imports are entry points of the installed package', async () => {
    const db = create();
    const payload = new BasePayload();

    payload.logger = { info: vi.fn(), error: vi.fn() } as unknown as Payload['logger'];

    payload.config = await buildConfig({
      secret: 'generated-schema-test',
      db,
      collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
    });

    payload.collections = Object.fromEntries(
      payload.config.collections.map((config) => [config.slug, { config }]),
    );

    const database = db.init({ payload });

    payload.db = database;

    await database.init!();

    const outputFile = join(dir, 'schema.ts');

    await database.generateSchema!({ log: false, outputFile, prettify: false });

    const source = await readFile(outputFile, 'utf8');
    const imports = [...source.matchAll(/from '([^']+)'/g)].map(([, specifier]) => specifier);

    const manifest = JSON.parse(await readFile(`packages/${folder}/package.json`, 'utf8')) as {
      name: string;
      exports: Record<string, unknown>;
    };

    const entries = Object.keys(manifest.exports).map((entry) => manifest.name + entry.slice(1));

    expect(source).toContain('posts');
    expect(imports.filter((specifier) => !entries.includes(specifier))).toEqual([]);
  });
});

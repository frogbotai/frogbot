import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { describe, expect, it, vi } from 'vitest';

import {
  BUILD,
  columns,
  frogbot,
  get,
  registrationOf,
  serviceLog,
  setText,
  useApps,
  write,
} from './harness';

describe('frogbot up and the database schema', { timeout: 600_000 }, () => {
  const { one } = useApps('schema', ['one']);

  it('adds a new required field to the database on the next update, keeping rows', async () => {
    const db = join(one, 'frogbot.db');
    const conn = new DatabaseSync(db);

    conn.prepare('INSERT INTO notes (title) VALUES (?)').run('kept');
    conn.close();

    write(
      one,
      'src/fields.ts',
      `import type { CollectionConfig } from 'frogbot';

export const noteFields: NonNullable<CollectionConfig['fields']> = [
  { name: 'title', type: 'text' },
  { name: 'dueDate', type: 'date', required: true },
];
`,
    );

    await vi.waitFor(() => expect(columns(db).map((c) => c.name)).toContain('due_date'), BUILD);
    await vi.waitFor(() => expect(registrationOf(one)?.state).toBe('running'), BUILD);

    expect(columns(db).find((c) => c.name === 'due_date')?.notnull).toBe(0);

    const read = new DatabaseSync(db, { readOnly: true });

    expect(read.prepare("SELECT count(*) AS n FROM notes WHERE title = 'kept'").get()).toEqual({
      n: 1,
    });

    read.close();
  });

  it('runs a `frogbot run` script without a terminal after a field was removed under `up`', async () => {
    const { url } = registrationOf(one)!;

    write(
      one,
      'src/fields.ts',
      `import type { CollectionConfig } from 'frogbot';

export const noteFields: NonNullable<CollectionConfig['fields']> = [{ name: 'title', type: 'text' }];
`,
    );

    setText(one, "'no due date'");

    await vi.waitFor(
      async () => expect((await get(`${url}/text`)).text).toBe('no due date'),
      BUILD,
    );

    expect(serviceLog(one)).toMatch(/Schema sync kept .*notes\.due_date/);
    expect(serviceLog(one)).not.toMatch(/ALTER TABLE/);
    expect(serviceLog(one)).not.toContain('\u001b[');

    write(
      one,
      'scripts/save.ts',
      `import { getFrogBot } from 'frogbot';

import config from '../src/frogbot.config';

const frogbot = await getFrogBot({ config });

await frogbot.create({ collection: 'notes', data: { title: 'saved' }, overrideAccess: true });
`,
    );

    const saved = await frogbot(one, 'run', 'scripts/save.ts');

    expect(saved.code, saved.output).toBe(0);
    expect(saved.output).not.toMatch(/data loss|unsettled top-level await/i);
    expect(columns(join(one, 'frogbot.db')).map((c) => c.name)).toContain('due_date');
  });
});

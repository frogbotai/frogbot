import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { type Access, buildConfig, type Field } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterEach, expect, it } from 'vitest';

import { mentionsPlugin } from '../../../packages/plugins/plugin-mentions/src/index.js';

const own: Access = ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false);

let dir: string;
let frogbot: FrogBot;

afterEach(async () => {
  await frogbot?.destroy();
  await rm(dir, { force: true, recursive: true });
});

it('reads mentions in an app that localizes a field the lookup filters on', async () => {
  dir = await mkdtemp(join(tmpdir(), 'localized-mentions-'));

  const config = await buildConfig({
    collections: [
      { slug: 'users', auth: true, fields: [] },
      {
        slug: 'notes',
        access: { read: own },
        fields: [
          { name: 'owner', type: 'relationship', relationTo: 'users' },
          { name: 'body', type: 'richText' },
        ],
      },
    ],
    db: sqliteAdapter({ client: { url: `file:${join(dir, 'test.db')}` } }),
    editor: lexicalEditor(),
    localization: { defaultLocale: 'en', locales: ['en', 'de'] },
    plugins: [
      mentionsPlugin({
        overrides: {
          slug: 'chips',
          fields: ({ defaultFields }) =>
            defaultFields.map((field) =>
              'name' in field && field.name === 'removed'
                ? ({ ...field, localized: true } as Field)
                : field,
            ),
        },
      }),
    ],
    secret: 'test-secret',
    typescript: { autoGenerate: false },
  });

  frogbot = await new FrogBot().init({ config });

  const user = await frogbot.create({
    collection: 'users',
    data: { email: 'ann@frogbot.local', password: 'password' },
    overrideAccess: true,
  });

  const note = await frogbot.create({
    collection: 'notes',
    data: { owner: user.id },
    overrideAccess: true,
  });

  const link = { relationTo: 'notes', value: note.id };

  await frogbot.create({
    collection: 'chips',
    data: { chipId: 'c', fieldPath: 'body', key: 'c', source: link, target: link },
    overrideAccess: true,
  });

  const { totalDocs } = await frogbot.find({
    collection: 'chips',
    overrideAccess: false,
    user: { ...user, collection: 'users' },
  });

  expect(totalDocs).toBe(1);
}, 60_000);

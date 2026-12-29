import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { type Access, buildConfig, type Field } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterEach, expect, it } from 'vitest';

import { formsPlugin } from '../../../packages/plugins/plugin-forms/src/index.js';
import { FORM_LINKS_SLUG } from '../../../packages/plugins/plugin-forms/src/links/access.js';

const own: Access = ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false);

let dir: string;
let frogbot: FrogBot;

afterEach(async () => {
  await frogbot?.destroy();
  await rm(dir, { force: true, recursive: true });
});

it('reads form links in an app that localizes a field the lookup filters on', async () => {
  dir = await mkdtemp(join(tmpdir(), 'localized-links-'));

  const config = await buildConfig({
    collections: [
      { slug: 'users', auth: true, fields: [] },
      {
        slug: 'notes',
        access: { read: own, update: own },
        fields: [{ name: 'owner', type: 'relationship', relationTo: 'users' }],
      },
    ],
    db: sqliteAdapter({ client: { url: `file:${join(dir, 'test.db')}` } }),
    localization: { defaultLocale: 'en', locales: ['en', 'de'] },
    plugins: [
      formsPlugin({
        collections: ['notes'],
        formLinkOverrides: {
          fields: ({ defaultFields }) =>
            defaultFields.map((field) =>
              'name' in field && field.name === 'collection'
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

  const form = await frogbot.db.create({
    collection: 'forms',
    data: { slug: 'f', collection: 'notes', mode: 'update', title: 'F' },
  });

  await frogbot.db.create({
    collection: FORM_LINKS_SLUG,
    data: {
      collection: { en: 'notes' },
      expiresAt: '2999-01-01T00:00:00.000Z',
      form: form.id,
      recordId: String(note.id),
      tokenHash: 'h',
    },
    locale: 'en',
  });

  const { totalDocs } = await frogbot.find({
    collection: FORM_LINKS_SLUG,
    overrideAccess: false,
    user: { ...user, collection: 'users' },
  });

  expect(totalDocs).toBe(1);
}, 60_000);

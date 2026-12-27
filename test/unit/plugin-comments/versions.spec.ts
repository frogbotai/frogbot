import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { buildConfig, type CollectionConfig } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { commentsPlugin } from '../../../packages/plugins/plugin-comments/src/index.js';

const open = { create: () => true, delete: () => true, read: () => true, update: () => true };

const collections: CollectionConfig[] = [
  { slug: 'users', auth: true, access: open, fields: [] },
  {
    slug: 'owned',
    access: { ...open, read: ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false) },
    fields: [{ name: 'owner', type: 'relationship', relationTo: 'users' }],
  },
];

const text = { type: 'text', text: 'Hi', version: 1 };
const layout = { direction: null, format: '', indent: 0, version: 1 };
const body = {
  root: { ...layout, type: 'root', children: [{ ...layout, type: 'paragraph', children: [text] }] },
};

let dir: string;
let frogbot: FrogBot;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'frogbot-comments-versions-'));

  const config = await buildConfig({
    secret: 'test-secret',
    collections,
    db: sqliteAdapter({ client: { url: `file:${join(dir, 'test.db')}` } }),
    editor: lexicalEditor(),
    plugins: [
      commentsPlugin({ collections: ['owned'], overrides: { versions: { drafts: true } } }),
    ],
    typescript: { autoGenerate: false },
  });

  frogbot = await new FrogBot().init({ config });
}, 60_000);

afterAll(async () => {
  await frogbot?.destroy();
  await rm(dir, { force: true, recursive: true });
});

it('shows a draft on another record than its comment to whoever may read both records', async () => {
  const [ana, sam] = await Promise.all(
    ['ana', 'sam'].map((name) =>
      frogbot.create({
        collection: 'users',
        data: { email: `${name}@frogbot.local`, password: 'password' },
        overrideAccess: true,
      }),
    ),
  );

  const [first, second] = await Promise.all(
    [ana, ana].map(({ id }) =>
      frogbot.create({ collection: 'owned', data: { owner: id }, overrideAccess: true }),
    ),
  );

  const { id } = await frogbot.create({
    collection: 'comments',
    data: { _status: 'published', body, collection: 'owned', documentId: String(first.id) },
    overrideAccess: true,
  });

  await frogbot.update({
    id,
    collection: 'comments',
    data: { _status: 'draft', documentId: String(second.id) },
    draft: true,
    overrideAccess: true,
  });

  const sees = async (user: typeof ana, draft: boolean) => {
    const found = await frogbot.findByID({
      id,
      collection: 'comments',
      depth: 0,
      disableErrors: true,
      draft,
      overrideAccess: false,
      req: await frogbot.createRequest({ user: { ...user, collection: 'users' } }),
    });

    return found?.documentId;
  };

  expect(await sees(ana, false)).toBe(String(first.id));
  expect(await sees(ana, true)).toBe(String(second.id));
  expect(await sees(sam, false)).toBeUndefined();
  expect(await sees(sam, true)).toBeUndefined();
});

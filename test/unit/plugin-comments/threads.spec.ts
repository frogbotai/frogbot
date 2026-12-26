import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { buildConfig, type CollectionAfterReadHook } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { commentsPlugin } from '../../../packages/plugins/plugin-comments/src/index.js';

const open = { create: () => true, delete: () => true, read: () => true, update: () => true };

const body = { root: { type: 'root', version: 1, children: [{ type: 'text', text: 'Hi' }] } };

const countOnce: CollectionAfterReadHook = async ({ doc, req }) => {
  if (!req.context.countOnce) return doc;

  req.context.countOnce = false;

  const { groups } = await req.frogbot.aggregate({
    collection: 'comments',
    overrideAccess: false,
    req,
    values: { comments: { count: true } },
  });

  req.context.all = groups[0].values.comments;

  return doc;
};

let dir: string;
let frogbot: FrogBot;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'frogbot-comments-threads-'));

  const config = await buildConfig({
    secret: 'test-secret',
    collections: [
      {
        slug: 'users',
        auth: true,
        access: { ...open, read: ({ req }) => ({ id: { equals: req.user?.id } }) },
        fields: [{ name: 'written', type: 'join', collection: 'comments', on: 'author' }],
        hooks: { afterRead: [countOnce] },
      },
      {
        slug: 'notes',
        access: { ...open, read: ({ req }) => ({ owner: { equals: req.user?.id } }) },
        fields: [{ name: 'owner', type: 'relationship', relationTo: 'users' }],
      },
    ],
    db: sqliteAdapter({ client: { url: `file:${join(dir, 'test.db')}` } }),
    editor: lexicalEditor(),
    plugins: [
      commentsPlugin({
        collections: ['notes', 'users'],
        overrides: {
          trash: true,
          fields: ({ defaultFields }) => [
            ...defaultFields,
            { name: 'parent', type: 'relationship', relationTo: 'comments' },
            { name: 'replies', type: 'join', collection: 'comments', on: 'parent' },
          ],
        },
      }),
    ],
    typescript: { autoGenerate: false },
  });

  frogbot = await new FrogBot().init({ config });
}, 60_000);

afterAll(async () => {
  await frogbot?.destroy();
  await rm(dir, { force: true, recursive: true });
});

it('joins replies left on any record the person may read, and no others', async () => {
  const user = await frogbot.create({
    collection: 'users',
    data: { email: 'ana@frogbot.local', password: 'password' },
    overrideAccess: true,
  });

  const note = async (owner?: number | string) => {
    const { id } = await frogbot.create({
      collection: 'notes',
      data: { owner },
      overrideAccess: true,
    });

    return String(id);
  };

  const post = (documentId: string, parent?: number | string) =>
    frogbot.create({
      collection: 'comments',
      data: { body, collection: 'notes', documentId, parent },
      overrideAccess: true,
    });

  const documentId = await note(user.id);
  const parent = await post(documentId);
  const reply = await post(await note(user.id), parent.id);

  await post(await note(), parent.id);

  const { docs } = await frogbot.find({
    collection: 'comments',
    depth: 0,
    overrideAccess: false,
    req: await frogbot.createRequest({ user: { ...user, collection: 'users' } }),
    where: { documentId: { equals: documentId } },
  });

  expect(docs).toMatchObject([{ id: parent.id, replies: { docs: [reply.id] } }]);
});

it('reads comments on a collection that joins or reads comments itself', async () => {
  const [sam, kim] = await Promise.all(
    ['sam', 'kim'].map((name) =>
      frogbot.create({
        collection: 'users',
        data: { email: `${name}@frogbot.local`, password: 'password' },
        overrideAccess: true,
      }),
    ),
  );

  const post = (author: number | string, documentId: number | string) =>
    frogbot.create({
      collection: 'comments',
      data: { author, body, collection: 'users', documentId: String(documentId) },
      overrideAccess: true,
    });

  const first = await post(kim.id, sam.id);
  const second = await post(sam.id, sam.id);

  await post(sam.id, kim.id);

  const req = await frogbot.createRequest({ user: { ...sam, collection: 'users' } });

  req.context.countOnce = true;

  const { docs } = await frogbot.find({
    collection: 'comments',
    depth: 0,
    overrideAccess: false,
    req,
    sort: 'id',
    where: { id: { equals: first.id } },
  });

  expect(docs.map(({ id }) => id)).toEqual([first.id]);
  expect(req.context.all).toBe(2);

  await frogbot.update({
    collection: 'comments',
    data: { deletedAt: new Date().toISOString() },
    id: second.id,
    overrideAccess: true,
  });

  const { docs: trashed } = await frogbot.find({
    collection: 'comments',
    depth: 0,
    overrideAccess: false,
    req: await frogbot.createRequest({ user: { ...sam, collection: 'users' } }),
    trash: true,
    where: { deletedAt: { exists: true } },
  });

  expect(trashed.map(({ id }) => id)).toEqual([second.id]);
}, 20_000);

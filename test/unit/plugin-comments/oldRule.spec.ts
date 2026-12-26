import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import {
  type Access,
  buildConfig,
  type CollectionConfig,
  executeAccess,
  type FrogBotRequest,
  type Where,
} from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { apiKeysPlugin, mintApiKey } from '../../../packages/plugins/plugin-api-keys/src/index.js';
import { readAccess } from '../../../packages/plugins/plugin-comments/src/access.js';
import { commentsPlugin } from '../../../packages/plugins/plugin-comments/src/index.js';

type Id = number | string;

const targets = ['open', 'owned', 'coded', 'listed'];
const strays = ['gone', '05', '1.5', '999999999999'];
const open = { create: () => true, delete: () => true, read: () => true, update: () => true };
const owner = { name: 'owner', type: 'relationship', relationTo: 'users' } as const;

const collections: CollectionConfig[] = [
  { slug: 'users', auth: true, access: open, fields: [] },
  { slug: 'open', access: open, fields: [owner] },
  {
    slug: 'owned',
    access: { ...open, read: ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false) },
    fields: [owner],
  },
  {
    slug: 'coded',
    access: { ...open, read: () => ({ id: { in: ['c0', 'c1', '2'] } }) },
    fields: [{ name: 'id', type: 'text', required: true }, owner],
  },
  {
    slug: 'listed',
    trash: true,
    access: { ...open, read: ({ req }) => ({ 'owner.email': { equals: req.user?.email ?? '' } }) },
    fields: [owner],
  },
];

async function everyRecordTheUserMayRead(req: FrogBotRequest): Promise<false | Where> {
  if (!req.user) return false;

  const or: Where[] = [];

  for (const slug of targets) {
    const { access } = req.frogbot.collections[slug].config;
    const rule = await executeAccess({ disableErrors: true, req, slug }, access.read);
    const own: Where = { collection: { equals: slug } };

    if (rule === true) or.push(own);
    if (!rule || rule === true) continue;

    const { docs } = await req.frogbot.find({
      collection: slug,
      depth: 0,
      overrideAccess: false,
      pagination: false,
      req,
      select: {},
    });

    or.push({ and: [own, { documentId: { in: docs.map(({ id }) => String(id)) } }] });
  }

  return or.length ? { or } : false;
}

const quick = readAccess(targets, 'comments');
let useOldRule = false;

const read: Access = (args) => (useOldRule ? everyRecordTheUserMayRead(args.req) : quick(args));

const layout = { direction: null, format: '', indent: 0, version: 1 };
const text = { type: 'text', text: 'Hi', version: 1 };
const body = {
  root: { ...layout, type: 'root', children: [{ ...layout, type: 'paragraph', children: [text] }] },
};

let state = 23;

const int = (max: number) => {
  state = (state * 1664525 + 1013904223) % 4294967296;

  return Math.floor((state / 4294967296) * max);
};

const pick = <T>(items: readonly T[]): T => items[int(items.length)];

const comments: { collection: string; documentId: string; id: Id }[] = [];
const callers: { headers: Record<string, string>; name: string }[] = [
  { name: 'signed out', headers: {} },
  { name: 'unknown key', headers: { Authorization: `Bearer fb_${'a'.repeat(43)}` } },
];

let dir: string;
let frogbot: FrogBot;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'frogbot-comments-old-rule-'));

  const config = await buildConfig({
    secret: 'test-secret',
    collections,
    db: sqliteAdapter({ client: { url: `file:${join(dir, 'test.db')}` } }),
    editor: lexicalEditor(),
    plugins: [
      apiKeysPlugin(),
      commentsPlugin({ collections: targets, overrides: { access: { read } } }),
    ],
    typescript: { autoGenerate: false },
  });

  frogbot = await new FrogBot().init({ config });

  const users: Id[] = [];

  for (const name of ['ana', 'sam', 'kim']) {
    const credentials = { email: `${name}@frogbot.local`, password: 'password' };
    const user = await frogbot.create({
      collection: 'users',
      data: credentials,
      overrideAccess: true,
    });

    const { token } = await frogbot.login({ collection: 'users', data: credentials });
    const minted = await mintApiKey({
      collectionSlug: 'api-keys',
      tokenPrefix: 'fb',
      name,
      req: await frogbot.createRequest({ user: { ...user, collection: 'users' } }),
    });

    users.push(user.id);

    callers.push(
      { name: `${name} signed in`, headers: { Authorization: `JWT ${token}` } },
      { name: `${name} with a key`, headers: { Authorization: `Bearer ${minted.token}` } },
    );
  }

  const records: Record<string, string[]> = {};

  for (const slug of targets) {
    records[slug] = [];

    for (let index = 0; index < 8; index++) {
      const { id } = await frogbot.create({
        collection: slug,
        data: {
          owner: pick(users),
          ...(slug === 'coded' ? { id: index % 2 ? `c${index}` : String(index) } : {}),
          ...(slug === 'listed' && index < 2 ? { deletedAt: new Date().toISOString() } : {}),
        },
        overrideAccess: true,
      });

      records[slug].push(String(id));
    }
  }

  for (let index = 0; index < 80; index++) {
    const collection = pick(targets);
    const documentId = index % 8 ? pick(records[collection]) : pick(strays);
    const { id } = await frogbot.create({
      collection: 'comments',
      data: { author: pick(users), body, collection, documentId },
      overrideAccess: true,
    });

    comments.push({ collection, documentId, id });
  }
}, 120_000);

afterAll(async () => {
  await frogbot?.destroy();
  await rm(dir, { force: true, recursive: true });
});

it('answers every caller as the rule that lists every readable record does', async () => {
  const clause = () => {
    const { collection, documentId, id } = pick(comments);

    return pick([
      `[collection][equals]=${collection}`,
      `[documentId][equals]=${documentId}`,
      `[documentId][not_equals]=${documentId}`,
      `[documentId][in]=${documentId},${pick(comments).documentId}`,
      `[id][equals]=${id}`,
      `[id][greater_than]=${id}`,
      '[author.email][contains]=a',
      '[documentId][exists]=true',
    ]);
  };

  const path = () => {
    if (int(6) === 0) return `/${pick(comments).id}?depth=0`;

    const group = pick(['and', 'or']);
    const clauses = Array.from({ length: int(4) }, (_, i) => `where[${group}][${i}]${clause()}`);
    const query = clauses.join('&');

    return int(4) === 0 ? `/count?${query}` : `?depth=0&limit=${pick([0, 5])}&sort=id&${query}`;
  };

  const ask = async (old: boolean, url: string, headers: Record<string, string>) => {
    useOldRule = old;

    const response = await frogbot.handleRequest(new Request(url, { headers }));
    const { doc, docs, id, totalDocs } = await response.json();

    return { status: response.status, doc, docs, id, totalDocs };
  };

  const answered = new Map<string, number>();

  for (let index = 0; index < 400; index++) {
    const { headers, name } = callers[index % callers.length];
    const url = `http://localhost/api/comments${path()}`;
    const old = await ask(true, url, headers);

    expect({ name, url, ...(await ask(false, url, headers)) }).toEqual({ name, url, ...old });

    if (old.status === 200) answered.set(name, (answered.get(name) ?? 0) + 1);
  }

  for (const { name } of callers.slice(2)) expect(answered.get(name)).toBeGreaterThan(20);

  expect(answered.get('signed out')).toBeUndefined();
}, 120_000);

it('answers the same when the app keeps `documentId` from its readers', async () => {
  const { flattenedFields } = frogbot.collections.comments.config;
  const documentId = flattenedFields.find(({ name }) => name === 'documentId')!;
  const { headers } = callers[2];

  const list = async (old: boolean) => {
    useOldRule = old;

    const url = 'http://localhost/api/comments?depth=0&limit=0&sort=id';
    const response = await frogbot.handleRequest(new Request(url, { headers }));

    return { status: response.status, docs: (await response.json()).docs };
  };

  documentId.access = { ...documentId.access, read: () => false };

  const old = await list(true);

  expect(old.docs.length).toBeGreaterThan(20);
  expect(await list(false)).toEqual(old);
});

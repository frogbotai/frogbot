import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import {
  buildConfig,
  type CollectionAfterOperationHook,
  type CollectionAfterReadHook,
  type CollectionConfig,
  type Where,
} from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { commentsPlugin } from '../../../packages/plugins/plugin-comments/src/index.js';

type Id = number | string;

type Doc = Record<string, unknown> & { id: Id };

type Comment = { author: Id; collection: string; documentId: string; id: Id };

type RecordDoc = { deletedAt?: string; id: Id; owner: Id; published: boolean };

const open = { create: () => true, delete: () => true, read: () => true, update: () => true };
const targets = ['open', 'closed', 'owned', 'drafts', 'coded'];
const codes = ['A-1', 'A-2', 'B-1'];
const strays = ['gone', '05', '1.5', '999999999999'];

const mine = (id: Id): Where => ({ owner: { equals: id } });

const fields: CollectionConfig['fields'] = [
  { name: 'owner', type: 'relationship', relationTo: 'users' },
];

const collections: CollectionConfig[] = [
  {
    slug: 'users',
    auth: true,
    access: open,
    fields: [{ name: 'written', type: 'join', collection: 'comments', on: 'author' }],
  },
  { slug: 'open', trash: true, access: open, fields },
  { slug: 'closed', access: { ...open, read: () => false }, fields },
  {
    slug: 'owned',
    access: {
      ...open,
      read: async ({ req }) => {
        await setImmediate();

        return req.user ? mine(req.user.id) : false;
      },
    },
    fields,
  },
  {
    slug: 'drafts',
    trash: true,
    versions: { drafts: true },
    access: {
      ...open,
      read: ({ req }) =>
        req.user ? { or: [{ _status: { equals: 'published' } }, mine(req.user.id)] } : false,
    },
    fields,
  },
  {
    slug: 'coded',
    access: { ...open, read: () => ({ id: { in: codes.slice(0, 2) } }) },
    fields: [{ name: 'id', type: 'text', required: true }, ...fields],
  },
  {
    slug: 'pins',
    access: open,
    fields: [{ name: 'comment', type: 'relationship', relationTo: 'comments' }],
  },
];

function random(seed: number) {
  let state = seed;

  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return state / 4294967296;
  };

  const int = (max: number) => Math.floor(next() * max);

  return { int, pick: <T>(items: readonly T[]): T => items[int(items.length)] };
}

const countAll: CollectionAfterReadHook = async ({ doc, req }) => {
  if (!req.context.countAll) return doc;

  const { groups } = await req.frogbot.aggregate({
    collection: 'comments',
    overrideAccess: false,
    req,
    values: { comments: { count: true } },
  });

  return { ...doc, all: groups[0].values.comments };
};

const countAfter: CollectionAfterOperationHook = async ({ operation, req, result }) => {
  if (!req.context.countAfter || (operation !== 'count' && operation !== 'find')) return result;

  const { groups } = await req.frogbot.aggregate({
    collection: 'comments',
    overrideAccess: false,
    req,
    values: { comments: { count: true } },
  });

  req.context.all = groups[0].values.comments;

  return result;
};

const body = {
  root: {
    type: 'root',
    direction: null,
    format: '',
    indent: 0,
    version: 1,
    children: [
      {
        type: 'paragraph',
        direction: null,
        format: '',
        indent: 0,
        version: 1,
        children: [{ type: 'text', text: 'Hi', version: 1 }],
      },
    ],
  },
};

describe('who can read a comment', () => {
  const records: Record<string, RecordDoc[]> = {};
  const users: Doc[] = [];
  let comments: Comment[] = [];
  let dir: string;
  let frogbot: FrogBot;
  let loner: Doc;

  const as = (user: Doc) => frogbot.createRequest({ user: { ...user, collection: 'users' } });

  const execute = (sql: string) =>
    (
      frogbot.db as unknown as { client: { execute: (sql: string) => Promise<unknown> } }
    ).client.execute(sql);

  const read = async (user: Doc, where?: Where) => {
    const { docs } = await frogbot.find({
      collection: 'comments',
      depth: 0,
      overrideAccess: false,
      pagination: false,
      req: await as(user),
      sort: 'id',
      where,
    });

    return docs.map(({ id }) => id);
  };

  const mayRead = (user: Doc, { collection, documentId }: Comment) => {
    if (collection === 'open') return true;

    const record = records[collection].find(({ id }) => String(id) === documentId);

    if (!record || record.deletedAt) return false;
    if (collection === 'owned') return record.owner === user.id;
    if (collection === 'drafts') return record.published || record.owner === user.id;

    return collection === 'coded' && codes.indexOf(documentId) < 2;
  };

  const matching = async (where?: Where) => {
    const { docs } = await frogbot.find({
      collection: 'comments',
      depth: 0,
      overrideAccess: true,
      pagination: false,
      sort: 'id',
      where,
    });

    return new Set(docs.map(({ id }) => id));
  };

  const expected = async (user: Doc, where?: Where) => {
    const matched = await matching(where);

    return comments
      .filter((comment) => matched.has(comment.id) && mayRead(user, comment))
      .map(({ id }) => id);
  };

  const comment = async (author: Id, collection: string, documentId: Id) => {
    const doc = await frogbot.create({
      collection: 'comments',
      data: { author, body, collection, documentId: String(documentId) },
      depth: 0,
      overrideAccess: true,
    });

    return { author, collection, documentId: String(documentId), id: doc.id };
  };

  const statements = async (run: () => Promise<unknown>) => {
    const { client } = frogbot.db as unknown as {
      client: { execute: (...args: unknown[]) => Promise<{ rows: unknown[] }> };
    };

    const original = client.execute;
    const rows: number[] = [];

    client.execute = async (...args) => {
      const result = await original.apply(client, args);

      rows.push(result.rows.length);

      return result;
    };

    try {
      await run();
    } finally {
      client.execute = original;
    }

    return { count: rows.length, rows: rows.reduce((sum, n) => sum + n, 0) };
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'frogbot-comments-access-'));

    const config = await buildConfig({
      secret: 'test-secret',
      collections,
      db: sqliteAdapter({ client: { url: `file:${join(dir, 'test.db')}` } }),
      editor: lexicalEditor(),
      plugins: [
        commentsPlugin({
          collections: targets,
          overrides: { hooks: { afterOperation: [countAfter], afterRead: [countAll] } },
        }),
      ],
      typescript: { autoGenerate: false },
    });

    frogbot = await new FrogBot().init({ config });

    const { int, pick } = random(7);

    for (const name of ['ana', 'sam', 'kim', 'loner']) {
      const user = await frogbot.create({
        collection: 'users',
        data: { email: `${name}@frogbot.local`, password: 'password' },
        overrideAccess: true,
      });

      users.push(user);
    }

    loner = users[3];

    for (const slug of targets) {
      records[slug] = [];

      for (let index = 0; index < (slug === 'coded' ? codes.length : 12); index++) {
        const owner = slug === 'owned' && index === 0 ? loner.id : pick(users.slice(0, 3)).id;
        const published = int(2) === 1;
        const doc = await frogbot.create({
          collection: slug,
          data: {
            owner,
            ...(slug === 'coded' ? { id: codes[index] } : {}),
            ...(slug === 'drafts' ? { _status: published ? 'published' : 'draft' } : {}),
          },
          overrideAccess: true,
        });

        records[slug].push({ id: doc.id, owner, published });
      }
    }

    for (let index = 0; index < 160; index++) {
      const slug = pick(targets);
      const target = index % 10 === 0 ? pick(strays) : pick(records[slug]).id;

      comments.push(await comment(pick(users.slice(0, 3)).id, slug, target));
    }

    for (const slug of ['open', 'drafts']) {
      for (const record of records[slug].slice(0, 4)) {
        const deletedAt = new Date().toISOString();

        await frogbot.update({
          collection: slug,
          data: { deletedAt },
          id: record.id,
          overrideAccess: true,
        });

        record.deletedAt = deletedAt;
      }
    }

    comments = comments.sort((a, b) => Number(a.id) - Number(b.id));
  }, 120_000);

  afterAll(async () => {
    await frogbot?.destroy();
    await rm(dir, { force: true, recursive: true });
  });

  it('gives every person exactly the comments on the records they may read, whatever they ask', async () => {
    const { int, pick } = random(11);

    const clause = (): Where => {
      const { collection, documentId, id } = pick(comments);
      const other = pick(comments);

      return pick<() => Where>([
        () => ({ collection: { equals: collection } }),
        () => ({ collection: { not_equals: collection } }),
        () => ({ documentId: { equals: documentId } }),
        () => ({ documentId: { not_equals: documentId } }),
        () => ({ documentId: { in: [documentId, other.documentId] } }),
        () => ({ documentId: { not_in: [documentId, other.documentId] } }),
        () => ({ documentId: { equals: "' or 1=1 --" } }),
        () => ({ documentId: { exists: true } }),
        () => ({ collection: { equals: collection }, documentId: { equals: documentId } }),
        () => ({ id: { equals: id } }),
        () => ({ id: { in: [id, other.id] } }),
        () => ({ id: { greater_than: id } }),
        () => ({ author: { equals: pick(users).id } }),
        () => ({ 'author.email': { contains: 'a' } }),
        () => ({ createdAt: { less_than: '2999-01-01T00:00:00.000Z' } }),
      ])();
    };

    const where = (depth: number): Where => {
      if (!depth || int(3) === 0) return clause();

      const parts = Array.from({ length: 1 + int(3) }, () => where(depth - 1));

      return pick<Where>([
        { and: parts },
        { or: parts },
        { AND: parts },
        { or: parts, ...clause() },
      ]);
    };

    let seen = 0;

    for (let index = 0; index < 400; index++) {
      const user = pick(users);
      const query = index % 20 === 0 ? undefined : where(3);
      const ids = await expected(user, query);

      expect({ index, ids: await read(user, query) }).toEqual({ index, ids });

      const { totalDocs } = await frogbot.count({
        collection: 'comments',
        overrideAccess: false,
        req: await as(user),
        where: query,
      });

      expect({ index, totalDocs }).toEqual({ index, totalDocs: ids.length });

      seen += ids.length;
    }

    expect(seen).toBeGreaterThan(1000);
  }, 120_000);

  it('answers the same by id, through a relationship and through a join', async () => {
    const pins = new Map<Id, Id>();

    for (const { id } of comments) {
      const pin = await frogbot.create({
        collection: 'pins',
        data: { comment: id },
        depth: 0,
        overrideAccess: true,
      });

      pins.set(pin.id, id);
    }

    for (const user of users) {
      const readable = new Set(comments.filter((item) => mayRead(user, item)).map(({ id }) => id));
      const req = await as(user);

      for (const { id } of comments) {
        const found = await frogbot.findByID({
          collection: 'comments',
          disableErrors: true,
          id,
          overrideAccess: false,
          req,
        });

        expect({ found: Boolean(found), id }).toEqual({ found: readable.has(id), id });
      }

      const { docs } = await frogbot.find({
        collection: 'pins',
        depth: 1,
        overrideAccess: false,
        pagination: false,
        req: await as(user),
      });

      const populated = docs.filter((doc) => typeof doc.comment === 'object');

      expect(new Set(populated.map((doc) => pins.get(doc.id)))).toEqual(readable);

      const { docs: people } = await frogbot.find({
        collection: 'users',
        joins: { written: { limit: 0 } },
        overrideAccess: false,
        req: await as(user),
      });

      const written = people.flatMap(({ written }) =>
        (written as { docs: (Doc | Id)[] }).docs.map((doc) =>
          typeof doc === 'object' ? doc.id : doc,
        ),
      );

      expect(new Set(written)).toEqual(readable);
    }
  }, 120_000);

  it('keeps reads apart when several run on one request at once', async () => {
    const [user] = users;
    const req = await as(user);
    const asked = Array.from({ length: 10 }, (_, index) => comments[index * 7]);
    const found = await Promise.all(
      asked.map(({ collection, documentId }) =>
        frogbot.find({
          collection: 'comments',
          depth: 0,
          overrideAccess: false,
          pagination: false,
          req,
          sort: 'id',
          where: { collection: { equals: collection }, documentId: { equals: documentId } },
        }),
      ),
    );

    for (const [index, { collection, documentId }] of asked.entries()) {
      const where = { collection: { equals: collection }, documentId: { equals: documentId } };

      expect(found[index].docs.map(({ id }) => id)).toEqual(await expected(user, where));
    }
  });

  it('lets a hook on the comments it found read all the others', async () => {
    const [user] = users;
    const { collection, documentId } = comments.find((item) => mayRead(user, item))!;
    const req = await as(user);

    req.context.countAll = true;

    const { docs } = await frogbot.find({
      collection: 'comments',
      depth: 0,
      overrideAccess: false,
      req,
      where: { collection: { equals: collection }, documentId: { equals: documentId } },
    });

    expect(docs[0]).toMatchObject({ all: (await expected(user)).length });
  });

  it('lets a hook after a count, or after a read that finds nothing, read all the others', async () => {
    const [user] = users;
    const { collection, documentId } = comments.find((item) => mayRead(user, item))!;
    const all = (await expected(user)).length;
    const req = await as(user);

    req.context.countAfter = true;

    await frogbot.count({
      collection: 'comments',
      overrideAccess: false,
      req,
      where: { collection: { equals: collection }, documentId: { equals: documentId } },
    });

    expect(req.context.all).toBe(all);

    delete req.context.all;

    await frogbot.find({
      collection: 'comments',
      overrideAccess: false,
      req,
      where: { documentId: { equals: 'nothing-here' } },
    });

    expect(req.context.all).toBe(all);
  });

  it('refuses a path nobody may query before it reaches the database', async () => {
    for (const path of ['nope', 'author.nope', 'author.hash']) {
      await expect(read(users[0], { [path]: { exists: true } })).rejects.toThrow(
        'The following path cannot be queried',
      );
    }
  });

  it('answers an empty list, not an error, when the person may read none of the records', async () => {
    const hidden = comments.find((item) => item.collection === 'owned' && !mayRead(loner, item))!;

    expect(
      await read(loner, {
        collection: { equals: 'owned' },
        documentId: { equals: hidden.documentId },
      }),
    ).toEqual([]);
  });

  it('follows a change of owner on the next read of the same request', async () => {
    const record = await frogbot.create({
      collection: 'owned',
      data: { owner: users[0].id },
      depth: 0,
      overrideAccess: true,
    });

    const { id } = await comment(users[1].id, 'owned', record.id);
    const req = await as(users[0]);
    const list = async () => {
      const { docs } = await frogbot.find({
        collection: 'comments',
        depth: 0,
        overrideAccess: false,
        req,
        where: { documentId: { equals: String(record.id) }, collection: { equals: 'owned' } },
      });

      return docs.map((doc) => doc.id);
    };

    expect(await list()).toEqual([id]);

    await frogbot.update({
      collection: 'owned',
      data: { owner: users[1].id },
      id: record.id,
      overrideAccess: true,
      req,
    });

    expect(await list()).toEqual([]);

    await frogbot.delete({ collection: 'owned', id: record.id, overrideAccess: true });
  });

  it('checks only the record a query names, however many the person may read', async () => {
    const [{ id: target }] = records.owned;
    const where: Where = {
      and: [
        { collection: { equals: 'owned' } },
        { documentId: { equals: String(target) } },
        { createdAt: { greater_than_equal: '2000-01-01T00:00:00.000Z' } },
      ],
    };

    comments.push(await comment(users[0].id, 'owned', target));

    const ids = await expected(loner, where);
    const few = await statements(async () => expect(await read(loner, where)).toEqual(ids));

    await execute(
      `insert into owned (id, owner_id) with recursive n(i) as (select 1 union all select i + 1 from n where i < 40000) select i + 1000, ${loner.id} from n`,
    );

    const many = await statements(async () => expect(await read(loner, where)).toEqual(ids));

    expect(ids.length).toBeGreaterThan(0);
    expect(many).toEqual(few);
    expect(many.rows).toBeLessThan(20);
  });

  it('starts from the commented records or the readable ones, whichever are fewer', async () => {
    const everyone = await Promise.all(users.map((user) => expected(user)));
    const few = await statements(async () => expect(await read(loner)).toEqual(everyone[3]));

    expect(few.rows).toBeLessThan(500);

    await execute(
      "insert into comments (id, collection, document_id) with recursive n(i) as (select 1 union all select i + 1 from n where i < 2500) select i + 10000, 'owned', i + 1000 from n",
    );

    const count = async (user: Doc) => {
      const { totalDocs } = await frogbot.count({
        collection: 'comments',
        overrideAccess: false,
        req: await as(user),
      });

      return totalDocs;
    };

    expect(await count(loner)).toBe(everyone[3].length + 2500);

    for (const index of [0, 1, 2]) {
      const { rows } = await statements(async () =>
        expect(await count(users[index])).toBe(everyone[index].length),
      );

      expect(rows).toBeLessThan(100);
    }
  });

  it('checks one record however many comments it has, and none when there are no comments', async () => {
    await execute(
      "insert into comments (id, collection, document_id) with recursive n(i) as (select 1 union all select i + 1 from n where i < 45000) select i + 100000, 'owned', '1001' from n",
    );

    const run = (documentId: string, total: number) =>
      statements(async () => {
        const { totalDocs } = await frogbot.count({
          collection: 'comments',
          overrideAccess: false,
          req: await as(loner),
          where: { collection: { equals: 'owned' }, documentId: { equals: documentId } },
        });

        expect(totalDocs).toBe(total);
      });

    expect((await run('1001', 45_001)).rows).toBeLessThan(20);
    expect((await run('nothing-here', 0)).rows).toBeLessThan(10);
  }, 60_000);
});

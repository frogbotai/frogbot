import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ToolCtx } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { noteTools, postTools, taskTools } from './config.js';
import type { RecordTask, RecordUser } from './frogbot-types.js';
import type { Role } from './shared.js';
import { agentSlug, databasePath, notesSlug, postsSlug, tasksSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const [
  describeCollection,
  findRecords,
  getRecord,
  ,
  countRecords,
  aggregateRecords,
  createRecord,
  updateRecords,
  deleteRecords,
] = taskTools;

const [describeNotes, , , , , , , , deleteNotes] = noteTools;

describe('recordTools', () => {
  let booted: BootedFrogBot;
  let editor: RecordUser;
  let viewer: RecordUser;
  let outsider: RecordUser;
  let users = 0;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'record-tools');
  });

  afterAll(async () => {
    await booted?.shutdown();
    await rm(databasePath, { force: true });
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    editor = await createUser('editor', 'frogs');
    viewer = await createUser('viewer', 'frogs');
    outsider = await createUser('editor', 'toads');
  });

  function createUser(role: Role, team: string): Promise<RecordUser> {
    users += 1;

    return booted.frogbot.create({
      collection: usersSlug,
      data: { email: `user-${users}@frogbot.test`, password: 'frogbot-test', role, team },
      overrideAccess: true,
    });
  }

  function createTask(data: Partial<RecordTask>): Promise<RecordTask> {
    return booted.frogbot.create({
      collection: tasksSlug,
      data: { title: 'Feed the frogs', team: 'frogs', ...data },
      overrideAccess: true,
    });
  }

  function readTask(id: number | string): Promise<RecordTask> {
    return booted.frogbot.findByID({
      collection: tasksSlug,
      id,
      overrideAccess: true,
    });
  }

  async function ctx(user: RecordUser | null, overrideAccess = false): Promise<ToolCtx> {
    const req = await booted.frogbot.createRequest(
      user ? { user: { ...user, collection: usersSlug } } : {},
    );

    return { req, agent: { slug: agentSlug, runId: 'run-1' }, overrideAccess };
  }

  it('boots an agent that lists every record tool', () => {
    expect(booted.frogbot.agents[agentSlug].config.tools?.map(({ slug }) => slug)).toEqual([
      'describe_collection',
      'find_records',
      'get_record',
      'open_record',
      'count_records',
      'aggregate_records',
      'create_record',
      'update_records',
      'delete_records',
    ]);
  });

  it('finds only the records the chatting user may read', async () => {
    const mine = await createTask({ title: 'Clean the pond', status: 'open' });

    await createTask({ title: 'Toad business', team: 'toads' });

    const result = await findRecords.execute({ collection: tasksSlug }, await ctx(viewer));

    expect(result.totalDocs).toBe(1);
    expect(result.docs.map(({ id }) => id)).toEqual([mine.id]);
  });

  it('passes where, sort and select through', async () => {
    await createTask({ title: 'B', status: 'open' });
    await createTask({ title: 'A', status: 'open' });
    await createTask({ title: 'C', status: 'done' });

    const { docs } = await findRecords.execute(
      {
        collection: tasksSlug,
        where: { status: { equals: 'open' } },
        sort: 'title',
        select: { title: true },
      },
      await ctx(viewer),
    );

    expect(docs.map(({ title }) => title)).toEqual(['A', 'B']);
    expect(Object.keys(docs[0]).sort()).toEqual(['id', 'title']);
  });

  it('returns at most 100 records however many the model asks for', async () => {
    await Promise.all(
      Array.from({ length: 105 }, (_, index) => createTask({ title: `Task ${index}` })),
    );

    const result = await findRecords.execute(
      { collection: tasksSlug, limit: 500 },
      await ctx(viewer),
    );

    expect(result.docs).toHaveLength(100);
    expect(result.totalDocs).toBe(105);
    expect(result.hasNextPage).toBe(true);

    const next = await findRecords.execute(
      { collection: tasksSlug, limit: 100, page: 2 },
      await ctx(viewer),
    );

    expect(next.docs).toHaveLength(5);
    expect(next.hasNextPage).toBe(false);
  });

  it('pages through aggregate groups', async () => {
    await Promise.all((['open', 'done', 'late'] as const).map((status) => createTask({ status })));

    const values = { tasks: { count: true as const } };
    const first = await aggregateRecords.execute(
      { collection: tasksSlug, groupBy: 'status', values, sort: 'status', limit: 2 },
      await ctx(viewer),
    );

    const second = await aggregateRecords.execute(
      { collection: tasksSlug, groupBy: 'status', values, sort: 'status', limit: 2, page: 2 },
      await ctx(viewer),
    );

    expect(first).toMatchObject({ totalGroups: 3, hasNextPage: true });
    expect(second).toMatchObject({ groups: [{ group: { status: 'open' } }], hasNextPage: false });
  });

  it('saves a draft in a collection with drafts unless the model publishes', async () => {
    const [, , , , , , createPost, updatePosts] = postTools;
    const draft = await createPost.execute(
      { collection: postsSlug, data: { title: 'Idea' } },
      await ctx(editor),
    );

    expect(draft._status).toBe('draft');

    const live = await booted.frogbot.create({
      collection: postsSlug,
      data: { title: 'Live', _status: 'published' },
      overrideAccess: true,
    });

    await updatePosts.execute(
      { collection: postsSlug, id: live.id, data: { title: 'Live, edited' } },
      await ctx(editor),
    );

    const published = await booted.frogbot.findByID({
      collection: postsSlug,
      id: live.id,
      overrideAccess: true,
    });

    const latest = await booted.frogbot.findByID({
      collection: postsSlug,
      id: live.id,
      draft: true,
      overrideAccess: true,
    });

    expect(published).toMatchObject({ title: 'Live', _status: 'published' });
    expect(latest).toMatchObject({ title: 'Live, edited', _status: 'draft' });

    const { docs } = await updatePosts.execute(
      { collection: postsSlug, id: live.id, data: { title: 'Live, edited', _status: 'published' } },
      await ctx(editor),
    );

    expect(docs[0]).toMatchObject({ title: 'Live, edited', _status: 'published' });
  });

  describe('draft reads', () => {
    const [, findPosts, getPost, openPost, , , createPost, updatePosts] = postTools;
    const sections = Array.from({ length: 5 }, (_, index) => ({
      blockType: 'text' as const,
      body: `Section ${index + 1}`,
    }));

    function createPublished(title: string) {
      return booted.frogbot.create({
        collection: postsSlug,
        data: { title, _status: 'published' },
        overrideAccess: true,
      });
    }

    it('reads back a never-published draft saved twice, by id and by its new title', async () => {
      const first = await createPost.execute(
        { collection: postsSlug, data: { title: 'Pricing' } },
        await ctx(editor),
      );

      const { docs } = await updatePosts.execute(
        { collection: postsSlug, id: first.id, data: { title: 'Pricing, new', sections } },
        await ctx(editor),
      );

      const blockIds = (docs[0].sections as { id: string }[]).map(({ id }) => id);

      expect(blockIds).toHaveLength(5);

      const read = await getPost.execute(
        { collection: postsSlug, id: first.id, draft: true },
        await ctx(editor),
      );

      expect(read).toMatchObject({ title: 'Pricing, new', _status: 'draft' });
      expect((read.sections as { id: string }[]).map(({ id }) => id)).toEqual(blockIds);

      const found = await findPosts.execute(
        { collection: postsSlug, where: { title: { equals: 'Pricing, new' } }, draft: true },
        await ctx(editor),
      );

      expect(found.docs.map(({ id }) => id)).toEqual([first.id]);
      expect(found.docs[0].sections).toHaveLength(5);
    });

    it('reads the newer draft of a published record only when asked, and says which version came back', async () => {
      const live = await createPublished('Live');
      const settled = await createPublished('Settled');

      await updatePosts.execute(
        { collection: postsSlug, id: live.id, data: { title: 'Live, edited' } },
        await ctx(editor),
      );

      expect(
        await getPost.execute(
          { collection: postsSlug, id: live.id, draft: true },
          await ctx(editor),
        ),
      ).toMatchObject({ title: 'Live, edited', _status: 'draft' });
      expect(
        await getPost.execute({ collection: postsSlug, id: live.id }, await ctx(editor)),
      ).toMatchObject({ title: 'Live', _status: 'published' });
      expect(
        await getPost.execute(
          { collection: postsSlug, id: settled.id, draft: true },
          await ctx(editor),
        ),
      ).toMatchObject({ title: 'Settled', _status: 'published' });

      const published = await findPosts.execute(
        { collection: postsSlug, where: { title: { equals: 'Live, edited' } } },
        await ctx(editor),
      );

      expect(published.docs).toEqual([]);
    });

    it('titles the opened record from the version it read', async () => {
      const live = await createPublished('Live');

      await updatePosts.execute(
        { collection: postsSlug, id: live.id, data: { title: 'Live, edited' } },
        await ctx(editor),
      );

      const shown = { collection: postsSlug, id: live.id, status: 'shown' as const };

      expect(
        await openPost.sources?.(shown, await ctx(editor), {
          collection: postsSlug,
          id: live.id,
          draft: true,
        }),
      ).toEqual([{ collection: postsSlug, id: live.id, title: 'Live, edited' }]);
      expect(
        await openPost.sources?.(shown, await ctx(editor), { collection: postsSlug, id: live.id }),
      ).toEqual([{ collection: postsSlug, id: live.id, title: 'Live' }]);
    });

    it('keeps read access: a published-only reader finds no record whose newest version is a draft, and still may not update', async () => {
      const live = await createPublished('Live');
      const settled = await createPublished('Settled');

      await updatePosts.execute(
        { collection: postsSlug, id: live.id, data: { title: 'Live, edited' } },
        await ctx(editor),
      );

      const unpublished = await booted.frogbot.create({
        collection: postsSlug,
        data: { title: 'Secret' },
        overrideAccess: true,
      });

      await expect(
        getPost.execute(
          { collection: postsSlug, id: unpublished.id, draft: true },
          await ctx(viewer),
        ),
      ).rejects.toThrow();

      const call = (id: number | string) => ({
        toolCallId: 'call-open',
        toolName: 'open_record',
        input: { collection: postsSlug, id, draft: true },
        messageId: 'm-1',
        chatId: 1,
        agentSlug,
        createdAt: new Date().toISOString(),
      });

      expect(
        await openPost.client.access?.({
          req: (await ctx(viewer)).req,
          call: call(unpublished.id),
        }),
      ).toBe(false);
      expect(
        await openPost.client.access?.({
          req: (await ctx(editor)).req,
          call: call(unpublished.id),
        }),
      ).toBe(true);

      await expect(
        getPost.execute(
          { collection: tasksSlug, id: unpublished.id, draft: true },
          await ctx(editor),
        ),
      ).rejects.toThrow();

      const found = await findPosts.execute(
        { collection: postsSlug, draft: true },
        await ctx(viewer),
      );

      expect(found.docs.map(({ id }) => id)).toEqual([settled.id]);

      await expect(
        updatePosts.execute(
          { collection: postsSlug, id: settled.id, data: { title: 'Hijacked' } },
          await ctx(viewer),
        ),
      ).rejects.toThrow();
      expect(
        await booted.frogbot.findByID({
          collection: postsSlug,
          id: settled.id,
          overrideAccess: true,
        }),
      ).toMatchObject({ title: 'Settled' });
    });
  });

  it('refuses a user with no read access instead of returning nothing', async () => {
    const task = await createTask({});

    await expect(findRecords.execute({ collection: tasksSlug }, await ctx(null))).rejects.toThrow();
    await expect(
      getRecord.execute({ collection: tasksSlug, id: task.id }, await ctx(outsider)),
    ).rejects.toThrow();
  });

  it('reads one record the user may read', async () => {
    const task = await createTask({ title: 'Count tadpoles' });

    expect(
      await getRecord.execute({ collection: tasksSlug, id: task.id }, await ctx(viewer)),
    ).toMatchObject({ id: task.id, title: 'Count tadpoles' });
  });

  it('refuses an update from a user who may read but not update, and leaves the record as it was', async () => {
    const task = await createTask({ title: 'Feed the frogs', status: 'open' });

    await expect(
      updateRecords.execute(
        { collection: tasksSlug, id: task.id, data: { status: 'done' } },
        await ctx(viewer),
      ),
    ).rejects.toThrow();

    expect(await readTask(task.id)).toMatchObject({ title: 'Feed the frogs', status: 'open' });
  });

  it('refuses an update to another team record', async () => {
    const task = await createTask({ status: 'open' });

    await expect(
      updateRecords.execute(
        { collection: tasksSlug, id: task.id, data: { status: 'done' } },
        await ctx(outsider),
      ),
    ).rejects.toThrow();

    expect((await readTask(task.id)).status).toBe('open');
  });

  it('lets a trusted run update without a user', async () => {
    const task = await createTask({ status: 'open' });

    await updateRecords.execute(
      { collection: tasksSlug, id: task.id, data: { status: 'done' } },
      await ctx(null, true),
    );

    expect((await readTask(task.id)).status).toBe('done');
  });

  it('updates only the fields it is sent', async () => {
    const task = await createTask({ title: 'Feed the frogs', status: 'open', budget: 20 });

    const saved = await updateRecords.execute(
      { collection: tasksSlug, id: task.id, data: { status: 'done' } },
      await ctx(editor),
    );

    expect(saved.docs[0]).toMatchObject({ title: 'Feed the frogs', status: 'done', budget: 20 });
    expect(await readTask(task.id)).toMatchObject({
      title: 'Feed the frogs',
      status: 'done',
      budget: 20,
    });
  });

  it('keeps field access: a field the user may not update stays as it was', async () => {
    const task = await createTask({ budget: 20 });

    await updateRecords.execute(
      { collection: tasksSlug, id: task.id, data: { budget: 9000, status: 'done' } },
      await ctx(editor),
    );

    expect(await readTask(task.id)).toMatchObject({ budget: 20, status: 'done' });
  });

  it('creates a record as the user, and refuses a user who may not create', async () => {
    const created = await createRecord.execute(
      { collection: tasksSlug, data: { title: 'Build a lily pad', team: 'frogs' } },
      await ctx(editor),
    );

    expect(await readTask(created.id)).toMatchObject({ title: 'Build a lily pad' });

    await expect(
      createRecord.execute(
        { collection: tasksSlug, data: { title: 'Sneaky', team: 'frogs' } },
        await ctx(viewer),
      ),
    ).rejects.toThrow();

    const { totalDocs } = await booted.frogbot.find({
      collection: tasksSlug,
      where: { title: { equals: 'Sneaky' } },
      overrideAccess: true,
    });

    expect(totalDocs).toBe(0);
  });

  it('updates every match of a where, but only the records the user may update', async () => {
    const open = await createTask({ title: 'Open', status: 'open' });
    const done = await createTask({ title: 'Done', status: 'done' });
    const toads = await createTask({ title: 'Toads', status: 'open', team: 'toads' });

    const result = await updateRecords.execute(
      { collection: tasksSlug, where: { status: { equals: 'open' } }, data: { status: 'late' } },
      await ctx(editor),
    );

    expect(result.docs.map(({ id }) => id)).toEqual([open.id]);
    expect((await readTask(open.id)).status).toBe('late');
    expect((await readTask(done.id)).status).toBe('done');
    expect((await readTask(toads.id)).status).toBe('open');
  });

  it('changes nothing when a user who may not update sends a where', async () => {
    const task = await createTask({ status: 'open' });

    const result: unknown = await Promise.resolve(
      updateRecords.execute(
        { collection: tasksSlug, where: { status: { equals: 'open' } }, data: { status: 'late' } },
        await ctx(viewer),
      ),
    ).catch((error: unknown) => error);

    expect(result).not.toMatchObject({ docs: [expect.anything()] });
    expect((await readTask(task.id)).status).toBe('open');
  });

  it('deletes one record, or every match, only where the user may delete', async () => {
    const one = await createTask({ title: 'One' });
    const old = await createTask({ title: 'Old', status: 'old' });
    const older = await createTask({ title: 'Older', status: 'old' });
    const toads = await createTask({ title: 'Toads', status: 'old', team: 'toads' });

    await expect(
      deleteRecords.execute({ collection: tasksSlug, id: one.id }, await ctx(viewer)),
    ).rejects.toThrow();
    expect(await readTask(one.id)).toMatchObject({ title: 'One' });

    expect(
      await deleteRecords.execute({ collection: tasksSlug, id: one.id }, await ctx(editor)),
    ).toEqual({ ids: [one.id], errors: [] });

    const many = await deleteRecords.execute(
      { collection: tasksSlug, where: { status: { equals: 'old' } } },
      await ctx(editor),
    );

    expect(many.ids.map(String).sort()).toEqual([old.id, older.id].map(String).sort());

    const { docs } = await booted.frogbot.find({ collection: tasksSlug, overrideAccess: true });

    expect(docs.map(({ id }) => id)).toEqual([toads.id]);
  });

  it('refuses a where that would match every record, and changes nothing', async () => {
    const open = await createTask({ status: 'open' });
    const done = await createTask({ status: 'done' });

    for (const where of [
      { and: [] },
      { or: [] },
      { status: {} },
      { status: { in: null } },
      { status: { not_in: null } },
    ]) {
      expect(
        updateRecords.inputSchema.safeParse({ collection: tasksSlug, where, data: { status: 'x' } })
          .success,
      ).toBe(false);
      expect(deleteRecords.inputSchema.safeParse({ collection: tasksSlug, where }).success).toBe(
        false,
      );
    }

    expect((await readTask(open.id)).status).toBe('open');
    expect((await readTask(done.id)).status).toBe('done');
  });

  it('refuses a where on a field the collection does not have', async () => {
    await expect(
      findRecords.execute(
        { collection: tasksSlug, where: { nope: { equals: 1 } } },
        await ctx(editor),
      ),
    ).rejects.toThrow();
  });

  it('describes the fields the user may read, and what they may do', async () => {
    const asEditor = await describeCollection.execute({ collection: tasksSlug }, await ctx(editor));
    const asViewer = await describeCollection.execute({ collection: tasksSlug }, await ctx(viewer));

    expect(asEditor).toMatchObject({
      collection: tasksSlug,
      access: { create: 'some', read: 'some', update: 'some', delete: 'some' },
      versions: { drafts: false },
    });
    expect(asViewer.access).toEqual({
      create: 'none',
      read: 'some',
      update: 'none',
      delete: 'none',
    });

    const fields = new Map(asEditor.fields.map((field) => [field.name, field]));

    expect(fields.get('title')).toMatchObject({ type: 'text', required: true });
    expect(fields.get('status')).toMatchObject({
      type: 'select',
      options: ['open', 'done', 'late', 'old'],
    });
    expect(fields.get('budget')).toMatchObject({ type: 'number', readOnly: true });
    expect(fields.has('secret')).toBe(false);
    expect(fields.get('owner')).toMatchObject({ type: 'relationship', relationTo: usersSlug });
    expect(fields.get('details')).toMatchObject({
      type: 'group',
      fields: [expect.objectContaining({ name: 'notes', type: 'textarea' })],
    });
    expect(Object.keys(asEditor).sort()).toEqual([
      'access',
      'collection',
      'fields',
      'label',
      'versions',
    ]);
    expect(fields.get('steps')).toMatchObject({
      type: 'blocks',
      blocks: [
        {
          slug: 'check',
          fields: expect.arrayContaining([
            expect.objectContaining({ name: 'done', type: 'checkbox' }),
          ]),
        },
      ],
    });
  });

  it('refuses to describe a collection the user may not read', async () => {
    await expect(
      describeCollection.execute({ collection: tasksSlug }, await ctx(null)),
    ).rejects.toThrow("You may not read the 'record-tasks' collection.");
  });

  it('counts only the records the user may read', async () => {
    await createTask({ status: 'open' });
    await createTask({ status: 'done' });
    await createTask({ status: 'open', team: 'toads' });

    expect(await countRecords.execute({ collection: tasksSlug }, await ctx(viewer))).toEqual({
      totalDocs: 2,
    });
    expect(
      await countRecords.execute(
        { collection: tasksSlug, where: { status: { equals: 'open' } } },
        await ctx(viewer),
      ),
    ).toEqual({ totalDocs: 1 });
    await expect(
      countRecords.execute({ collection: tasksSlug }, await ctx(null)),
    ).rejects.toThrow();
  });

  it('totals only the records the user may read', async () => {
    await createTask({ status: 'open', budget: 10 });
    await createTask({ status: 'open', budget: 30 });
    await createTask({ status: 'done', budget: 5 });
    await createTask({ status: 'open', budget: 1000, team: 'toads' });

    const result = await aggregateRecords.execute(
      {
        collection: tasksSlug,
        groupBy: 'status',
        values: { tasks: { count: true }, budget: { sum: 'budget' } },
        sort: '-budget',
      },
      await ctx(viewer),
    );

    expect(result.groups).toEqual([
      { group: { status: 'open' }, values: { tasks: 2, budget: 40 } },
      { group: { status: 'done' }, values: { tasks: 1, budget: 5 } },
    ]);
    expect(result).toMatchObject({ totalGroups: 2, hasNextPage: false });

    expect(
      await aggregateRecords.execute(
        { collection: tasksSlug, values: { tasks: { count: true }, budget: { sum: 'budget' } } },
        await ctx(viewer),
      ),
    ).toMatchObject({ groups: [{ group: {}, values: { tasks: 3, budget: 45 } }] });

    await expect(
      aggregateRecords.execute(
        { collection: tasksSlug, groupBy: 'status', values: { tasks: { count: true } } },
        await ctx(null),
      ),
    ).rejects.toThrow(/not allowed|Forbidden/i);
  });

  it('asks access rules the way the admin does, with the operation on the request', async () => {
    const described = await describeNotes.execute({ collection: notesSlug }, await ctx(editor));

    expect(described.fields.find(({ name }) => name === 'reviewedBy')).toMatchObject({
      type: 'text',
      readOnly: true,
    });
  });

  it('saves each write sent in parallel that succeeds, and only fails the one that does', async () => {
    const shared = await ctx(editor);
    const results = await Promise.allSettled([
      createRecord.execute(
        { collection: tasksSlug, data: { title: 'One', team: 'frogs' } },
        shared,
      ),
      createRecord.execute({ collection: tasksSlug, data: { team: 'frogs' } }, shared),
      createRecord.execute(
        { collection: tasksSlug, data: { title: 'Three', team: 'frogs' } },
        shared,
      ),
    ]);

    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);

    const { docs } = await booted.frogbot.find({ collection: tasksSlug, overrideAccess: true });

    expect(docs.map(({ title }) => title).sort()).toEqual(['One', 'Three']);
  });

  it('moves deleted records to the trash in a collection with trash, as the admin does', async () => {
    const note = await booted.frogbot.create({
      collection: notesSlug,
      data: { title: 'Recover me' },
      overrideAccess: true,
    });

    expect(
      await deleteNotes.execute({ collection: notesSlug, id: note.id }, await ctx(editor)),
    ).toEqual({ ids: [note.id], errors: [] });

    const live = await booted.frogbot.find({ collection: notesSlug, overrideAccess: true });
    const trashed = await booted.frogbot.find({
      collection: notesSlug,
      where: { id: { equals: note.id } },
      trash: true,
      overrideAccess: true,
    });

    expect(live.docs.map(({ id }) => id)).not.toContain(note.id);
    expect(trashed.docs).toEqual([
      expect.objectContaining({ id: note.id, deletedAt: expect.any(String) }),
    ]);
  });
});

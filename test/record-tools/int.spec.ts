import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ToolCtx } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { taskTools } from './config.js';
import type { RecordTask, RecordUser, Role } from './shared.js';
import { agentSlug, databasePath, tasksSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const [findRecords, getRecord, createRecord, updateRecords, deleteRecords] = taskTools;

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
    }) as Promise<RecordUser>;
  }

  function createTask(data: Partial<RecordTask>): Promise<RecordTask> {
    return booted.frogbot.create({
      collection: tasksSlug,
      data: { title: 'Feed the frogs', team: 'frogs', ...data },
      overrideAccess: true,
    }) as Promise<RecordTask>;
  }

  function readTask(id: RecordTask['id']): Promise<RecordTask> {
    return booted.frogbot.findByID({
      collection: tasksSlug,
      id,
      overrideAccess: true,
    }) as Promise<RecordTask>;
  }

  async function ctx(user: RecordUser | null, overrideAccess = false): Promise<ToolCtx> {
    const req = await booted.frogbot.createRequest(
      user ? { user: { ...user, collection: usersSlug } } : {},
    );

    return { req, agent: { slug: agentSlug, runId: 'run-1' }, overrideAccess };
  }

  it('boots an agent that lists the five record tools', () => {
    expect(booted.frogbot.agents[agentSlug].config.tools?.map(({ slug }) => slug)).toEqual([
      'find_records',
      'get_record',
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

    const result = await updateRecords
      .execute(
        { collection: tasksSlug, where: { status: { equals: 'open' } }, data: { status: 'late' } },
        await ctx(viewer),
      )
      .catch((error: unknown) => error);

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
});

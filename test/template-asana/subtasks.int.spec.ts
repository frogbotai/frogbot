import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBotInstance } from 'frogbot';
import { ensureAutonumbers } from 'frogbot/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import type { Task } from './frogbot-types.js';
import { filesDir, importsDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const system = { overrideAccess: true, depth: 0 };

describe('asana template subtasks', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'template-asana-subtasks');
    frogbot = booted.frogbot;
  });

  afterAll(async () => {
    await booted.shutdown();
    await rm(filesDir, { recursive: true, force: true });
    await rm(importsDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await clearAndSeed(frogbot, 'empty');
    await ensureAutonumbers(frogbot);
  });

  const project = async (key: string) =>
    (await frogbot.create({
      collection: 'projects',
      data: { name: key, key },
      ...system,
    })) as { id: number | string };

  const task = async (data: Record<string, unknown>) =>
    (await frogbot.create({ collection: 'tasks', data, ...system } as never)) as Task;

  const update = async (id: Task['id'], data: Record<string, unknown>) =>
    (await frogbot.update({ collection: 'tasks', id, data, ...system } as never)) as Task;

  const read = (id: Task['id']) => frogbot.findByID({ collection: 'tasks', id, ...system });

  it('lets a subtask be completed after its parent is deleted', async () => {
    const web = await project('WEB');
    const parent = await task({ title: 'Pricing page', project: web.id });
    const subtask = await task({ title: 'FAQ', parent: parent.id });

    await frogbot.delete({ collection: 'tasks', id: parent.id, overrideAccess: true });

    await expect(update(subtask.id, { completed: true })).resolves.toMatchObject({
      completed: true,
    });

    const after = await read(subtask.id);

    expect(after.project).toBe(web.id);
    expect(after.parent ?? null).toBeNull();
  });

  const trash = (id: Task['id']) => update(id, { deletedAt: new Date().toISOString() });

  const restore = (id: Task['id']) =>
    frogbot.update({
      collection: 'tasks',
      id,
      data: { deletedAt: null },
      trash: true,
      ...system,
    } as never) as Promise<Task>;

  it('keeps a subtask under its parent when the parent is trashed, the subtask edited, and the parent restored', async () => {
    const web = await project('WEB');
    const parent = await task({ title: 'Pricing page', project: web.id });
    const subtask = await task({ title: 'FAQ', parent: parent.id });

    await trash(parent.id);
    await update(subtask.id, { completed: true });
    await restore(parent.id);

    const after = await read(subtask.id);

    expect(after).toMatchObject({ completed: true, parent: parent.id, project: web.id });
  });

  it('drops a trashed subtask from its parent’s subtasks join and brings it back on restore', async () => {
    const web = await project('WEB');
    const parent = await task({ title: 'Pricing page', project: web.id });
    const kept = await task({ title: 'Copy', parent: parent.id });
    const gone = await task({ title: 'FAQ', parent: parent.id });
    const ids = async () => {
      const doc = (await read(parent.id)) as { subtasks?: { docs?: unknown[] } };

      return (doc.subtasks?.docs ?? []).map((entry) =>
        entry !== null && typeof entry === 'object' ? (entry as Task).id : entry,
      );
    };

    await trash(gone.id);

    expect(await ids()).toEqual([kept.id]);

    await restore(gone.id);

    expect(await ids()).toEqual([kept.id, gone.id]);
  });

  it('refuses a trashed task as a new parent', async () => {
    const web = await project('WEB');
    const trashed = await task({ title: 'Pricing page', project: web.id });
    const other = await task({ title: 'FAQ', project: web.id });

    await trash(trashed.id);

    await expect(update(other.id, { parent: trashed.id })).rejects.toThrow('Parent');
    expect((await read(other.id)).parent ?? null).toBeNull();
  });

  it('refuses a cycle through a trashed ancestor', async () => {
    const web = await project('WEB');
    const top = await task({ title: 'Pricing page', project: web.id });
    const middle = await task({ title: 'FAQ', parent: top.id });
    const bottom = await task({ title: 'Answers', parent: middle.id });

    await trash(middle.id);

    await expect(update(top.id, { parent: bottom.id })).rejects.toThrow(
      "A task can't be a subtask of itself or of its own subtask.",
    );
  });

  it('gives a trashed subtask its parent’s new project when it is restored', async () => {
    const web = await project('WEB');
    const app = await project('APP');
    const parent = await task({ title: 'Pricing page', project: web.id });
    const subtask = await task({ title: 'FAQ', parent: parent.id });

    await trash(subtask.id);
    await update(parent.id, { project: app.id });
    await restore(subtask.id);

    expect(await read(subtask.id)).toMatchObject({ parent: parent.id, project: app.id });
  });

  it('moves a task’s subtasks with it when the task changes project', async () => {
    const web = await project('WEB');
    const app = await project('APP');
    const parent = await task({ title: 'Pricing page', project: web.id });
    const subtask = await task({ title: 'FAQ', parent: parent.id });
    const grandchild = await task({ title: 'Answers', parent: subtask.id });

    await update(parent.id, { project: app.id });

    expect((await read(parent.id)).project).toBe(app.id);

    const moved = await read(subtask.id);

    expect(moved.project).toBe(app.id);
    expect(moved.key).toMatch(/^APP-\d+$/);
    expect((await read(grandchild.id)).project).toBe(app.id);
  });

  it('keeps a moved task’s subtasks in its new project when it is parented across projects', async () => {
    const web = await project('WEB');
    const app = await project('APP');
    const target = await task({ title: 'Pricing page', project: web.id });
    const moved = await task({ title: 'Store listing', project: app.id });
    const child = await task({ title: 'Screenshots', parent: moved.id });

    const after = await update(moved.id, { parent: target.id });

    expect(after.project).toBe(web.id);
    expect(after.key).toMatch(/^WEB-\d+$/);
    expect((await read(child.id)).project).toBe(web.id);
  });
});

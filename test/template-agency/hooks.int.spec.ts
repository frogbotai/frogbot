import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBotInstance } from 'frogbot';
import { ensureAutonumbers } from 'frogbot/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { filesDir, importsDir, mediaDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const system = { overrideAccess: true, depth: 0 } as const;

type Doc = { id: number | string; [key: string]: unknown };

describe('agency template hooks', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;
  let create: (collection: string, data: Record<string, unknown>) => Promise<Doc>;
  let update: (collection: string, id: Doc['id'], data: Record<string, unknown>) => Promise<Doc>;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'template-agency-hooks');
    frogbot = booted.frogbot;

    create = (collection, data) =>
      (frogbot.create as (args: object) => Promise<Doc>)({ collection, data, ...system });

    update = (collection, id, data) =>
      (frogbot.update as (args: object) => Promise<Doc>)({ collection, id, data, ...system });
  });

  afterAll(async () => {
    await booted.shutdown();
    await rm(filesDir, { recursive: true, force: true });
    await rm(importsDir, { recursive: true, force: true });
    await rm(mediaDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await clearAndSeed(frogbot, 'empty');
    await ensureAutonumbers(frogbot);
  });

  it('numbers invoices INV-0001, INV-0002 and totals their lines to the cent', async () => {
    const client = await create('clients', { name: 'Lumen Labs' });

    const first = await create('invoices', {
      client: client.id,
      lines: [
        { description: 'Design', hours: 12.5, rate: 150 },
        { description: 'Build', hours: 0.333, rate: 99.99 },
      ],
    });

    const second = await create('invoices', { client: client.id });

    expect(first.reference).toBe('INV-0001');
    expect(first.total).toBe(1908.3);
    expect(second.reference).toBe('INV-0002');
    expect(second.total).toBe(0);
  });

  it('keeps the total right when a line changes, and the reference when only the status does', async () => {
    const client = await create('clients', { name: 'Lumen Labs' });
    const invoice = await create('invoices', {
      client: client.id,
      lines: [{ description: 'Design', hours: 10, rate: 100 }],
    });

    const relined = await update('invoices', invoice.id, {
      lines: [
        { description: 'Design', hours: 10, rate: 100 },
        { description: 'Extra round', hours: 2, rate: 100 },
      ],
    });

    const sent = await update('invoices', invoice.id, { status: 'sent' });

    expect(relined.total).toBe(1200);
    expect(sent.total).toBe(1200);
    expect(sent.reference).toBe('INV-0001');
  });

  it("copies a playbook's text into bodyText, so search finds words in the page", async () => {
    const playbook = await create('playbooks', {
      title: 'Running a kickoff',
      body: {
        root: {
          type: 'root',
          version: 1,
          direction: null,
          format: '',
          indent: 0,
          children: [
            {
              type: 'paragraph',
              version: 1,
              direction: null,
              format: '',
              indent: 0,
              textFormat: 0,
              children: [
                {
                  type: 'text',
                  version: 1,
                  text: 'Book the room a week ahead.',
                  detail: 0,
                  format: 0,
                  mode: 'normal',
                  style: '',
                },
              ],
            },
          ],
        },
      },
      _status: 'published',
    });

    expect(playbook.bodyText).toContain('Book the room a week ahead.');

    const { docs } = await frogbot.find({
      collection: 'playbooks',
      where: { bodyText: { like: 'room a week' } },
      ...system,
    });

    expect(docs.map(({ id }) => id)).toEqual([playbook.id]);
  });

  it("gives a subtask its parent's project and moves it when the parent moves", async () => {
    const client = await create('clients', { name: 'Lumen Labs' });
    const web = await create('projects', { name: 'Website', key: 'WEB', client: client.id });
    const app = await create('projects', { name: 'App', key: 'APP', client: client.id });
    const parent = await create('tasks', { title: 'Launch', project: web.id });
    const subtask = await create('tasks', { title: 'Write the post', parent: parent.id });

    expect(subtask.project).toBe(web.id);

    await update('tasks', parent.id, { project: app.id });

    const moved = await frogbot.findByID({ collection: 'tasks', id: subtask.id, ...system });

    expect(moved.project).toBe(app.id);
  });

  describe('a parent task in the trash', () => {
    let web: Doc;

    beforeEach(async () => {
      const client = await create('clients', { name: 'Lumen Labs' });

      web = await create('projects', { name: 'Website', key: 'WEB', client: client.id });
    });

    const read = (id: Doc['id']) => frogbot.findByID({ collection: 'tasks', id, ...system });

    const trash = (id: Doc['id']) => update('tasks', id, { deletedAt: new Date().toISOString() });

    const restore = (id: Doc['id']) =>
      (frogbot.update as (args: object) => Promise<Doc>)({
        collection: 'tasks',
        id,
        data: { deletedAt: null },
        trash: true,
        ...system,
      });

    it('keeps a subtask under its parent when the parent is trashed, the subtask edited, and the parent restored', async () => {
      const parent = await create('tasks', { title: 'Pricing page', project: web.id });
      const subtask = await create('tasks', { title: 'FAQ', parent: parent.id });

      await trash(parent.id);
      await update('tasks', subtask.id, { completed: true });
      await restore(parent.id);

      expect(await read(subtask.id)).toMatchObject({
        completed: true,
        parent: parent.id,
        project: web.id,
      });
    });

    it('refuses a trashed task as a new parent', async () => {
      const trashed = await create('tasks', { title: 'Pricing page', project: web.id });
      const other = await create('tasks', { title: 'FAQ', project: web.id });

      await trash(trashed.id);

      await expect(update('tasks', other.id, { parent: trashed.id })).rejects.toThrow('Parent');
      expect((await read(other.id)).parent ?? null).toBeNull();
    });

    it('refuses a cycle through a trashed ancestor', async () => {
      const top = await create('tasks', { title: 'Pricing page', project: web.id });
      const middle = await create('tasks', { title: 'FAQ', parent: top.id });
      const bottom = await create('tasks', { title: 'Answers', parent: middle.id });

      await trash(middle.id);

      await expect(update('tasks', top.id, { parent: bottom.id })).rejects.toThrow(
        "A task can't be a subtask of itself or of its own subtask.",
      );
    });
  });
});

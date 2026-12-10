import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { CollectionSlug, FrogBotInstance } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';
import { ensureAutonumbers } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  markOverdueInvoices,
  markOverdueTask,
} from '../../templates/agency/src/jobs/markOverdue.js';
import { day as seedDay } from '../../templates/agency/src/seed/dates.js';
import { seed } from '../../templates/agency/src/seed/index.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { filesDir, importsDir, mediaDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Doc = { id: number | string; [key: string]: unknown };

type User = Doc & { collection: 'users' };

const DAY = 86_400_000;

describe('agency template rules', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'template-agency-rules');
    frogbot = booted.frogbot;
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

  const make = (collection: CollectionSlug, data: Record<string, unknown>) =>
    (frogbot.create as (args: object) => Promise<Doc>)({
      collection,
      data,
      overrideAccess: true,
    });

  const person = async (name: string, roles: string[]): Promise<User> => ({
    ...(await make('users', {
      email: `${name.toLowerCase()}@example.com`,
      name,
      password: 'frogbot-test',
      roles,
    })),
    collection: 'users',
  });

  const as = (user: User) => ({
    create: (collection: CollectionSlug, data: Record<string, unknown>, draft = false) =>
      (frogbot.create as (args: object) => Promise<Doc>)({
        collection,
        data,
        draft,
        user,
        overrideAccess: false,
        depth: 0,
      }),
    update: (
      collection: CollectionSlug,
      id: Doc['id'],
      data: Record<string, unknown>,
      draft = false,
    ) =>
      (frogbot.update as (args: object) => Promise<Doc>)({
        collection,
        id,
        data,
        draft,
        user,
        overrideAccess: false,
        depth: 0,
      }),
  });

  const inbox = async (user: User) =>
    (
      await (frogbot.find as (args: object) => Promise<{ docs: Doc[] }>)({
        collection: 'notifications',
        where: { user: { equals: user.id } },
        sort: 'createdAt',
        depth: 0,
        overrideAccess: true,
        pagination: false,
      })
    ).docs;

  const healthOf = async (project: Doc) =>
    (
      await frogbot.findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        overrideAccess: true,
      })
    ).health;

  async function studio() {
    const maya = await person('Maya', ['manager']);
    const theo = await person('Theo', ['member']);
    const ines = await person('Ines', ['member']);
    const client = await frogbot.create({
      collection: 'clients',
      data: { name: 'Lumen Labs', owner: maya.id },
      overrideAccess: true,
    } as never);

    const project = await frogbot.create({
      collection: 'projects',
      data: {
        name: 'Website relaunch',
        key: 'WEB',
        client: client.id,
        health: 'on-track',
        lead: maya.id,
        members: [theo.id, ines.id],
      },
      overrideAccess: true,
    } as never);

    return { client, ines, maya, project, theo };
  }

  describe('assigning a task', () => {
    it('tells the new assignee who assigned what, with a link to the task', async () => {
      const { maya, project, theo } = await studio();

      const task = await as(maya).create('tasks', {
        title: 'Write the launch post',
        project: project.id,
        assignee: theo.id,
      });

      const [note, ...rest] = await inbox(theo);

      expect(rest).toHaveLength(0);
      expect(note).toMatchObject({
        title: 'Maya assigned you “Write the launch post”',
        link: `/collections/tasks/${task.id}`,
        kind: 'assigned',
        actor: maya.id,
      });
    });

    it('tells nobody when you assign a task to yourself', async () => {
      const { project, theo } = await studio();

      await as(theo).create('tasks', {
        title: 'My own job',
        project: project.id,
        assignee: theo.id,
      });

      expect(await inbox(theo)).toHaveLength(0);
    });

    it('tells only the new assignee on a reassign, and nobody on an edit that keeps the assignee', async () => {
      const { ines, maya, project, theo } = await studio();
      const task = await as(maya).create('tasks', {
        title: 'Review copy',
        project: project.id,
        assignee: theo.id,
      });

      await as(maya).update('tasks', task.id, { status: 'in-progress' });

      expect(await inbox(theo)).toHaveLength(1);

      await as(maya).update('tasks', task.id, { assignee: ines.id });

      expect(await inbox(theo)).toHaveLength(1);
      expect(await inbox(ines)).toHaveLength(1);
    });
  });

  describe('publishing an update', () => {
    it("sets the project's health and tells the lead and members, but not the author", async () => {
      const { ines, maya, project, theo } = await studio();

      const update = await as(theo).create('updates', {
        title: 'Launch slips a week',
        project: project.id,
        health: 'at-risk',
        _status: 'published',
      });

      const saved = await frogbot.findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        overrideAccess: true,
      });

      expect(saved.health).toBe('at-risk');
      expect(await inbox(theo)).toHaveLength(0);

      for (const user of [maya, ines]) {
        expect(await inbox(user)).toEqual([
          expect.objectContaining({
            title: 'Theo posted an update on Website relaunch: Launch slips a week',
            link: `/collections/updates/${update.id}`,
            kind: 'update',
          }),
        ]);
      }
    });

    it('names the author and skips them when someone else publishes their draft', async () => {
      const { ines, maya, project, theo } = await studio();

      const draft = await as(theo).create(
        'updates',
        { title: 'Week 4', project: project.id, health: 'at-risk' },
        true,
      );

      await as(maya).update('updates', draft.id, { _status: 'published' });

      expect(await inbox(theo)).toHaveLength(0);
      expect(await inbox(maya)).toHaveLength(0);
      expect(await inbox(ines)).toEqual([
        expect.objectContaining({
          title: 'Theo posted an update on Website relaunch: Week 4',
        }),
      ]);
    });

    it("leaves the project's health alone when the update has none", async () => {
      const { maya, project, theo } = await studio();

      await as(theo).create('updates', {
        title: 'Notes from the call',
        project: project.id,
        health: null,
        _status: 'published',
      });

      const saved = await frogbot.findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        overrideAccess: true,
      });

      expect(saved.health).toBe('on-track');
      expect(await inbox(maya)).toHaveLength(1);
    });

    it('still publishes on a project in the trash, and tells nobody', async () => {
      const { maya, project, theo } = await studio();

      const draft = await as(theo).create(
        'updates',
        { title: 'Late note', project: project.id, health: 'at-risk' },
        true,
      );

      await frogbot.update({
        collection: 'projects',
        id: project.id,
        data: { deletedAt: new Date().toISOString() },
        overrideAccess: true,
      } as never);

      const saved = await as(theo).update('updates', draft.id, { _status: 'published' });

      expect(saved._status).toBe('published');
      expect(await inbox(maya)).toHaveLength(0);
    });

    it('does nothing for a draft, then acts once when the draft is published', async () => {
      const { maya, project, theo } = await studio();

      const draft = await as(theo).create(
        'updates',
        { title: 'Week 3', project: project.id, health: 'off-track' },
        true,
      );

      let saved = await frogbot.findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        overrideAccess: true,
      });

      expect(saved.health).toBe('on-track');
      expect(await inbox(maya)).toHaveLength(0);

      await as(theo).update('updates', draft.id, { _status: 'published' });
      await as(theo).update('updates', draft.id, { title: 'Week 3, fixed typo' });

      saved = await frogbot.findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        overrideAccess: true,
      });

      expect(saved.health).toBe('off-track');
      expect(await inbox(maya)).toHaveLength(1);
    });

    it('tells the team once when a published update is edited as a draft and published again', async () => {
      const { ines, maya, project, theo } = await studio();
      const draft = await as(theo).create(
        'updates',
        { title: 'Week 2', project: project.id, health: 'on-track' },
        true,
      );

      await as(theo).update('updates', draft.id, { _status: 'published' });

      expect(await inbox(maya)).toHaveLength(1);

      await as(theo).update('updates', draft.id, { title: 'Week 2, typo fixed' }, true);
      await as(theo).update('updates', draft.id, { _status: 'published' });

      expect(await inbox(maya)).toHaveLength(1);
      expect(await inbox(ines)).toHaveLength(1);
    });

    it("keeps the newer update's health when an older update is edited and published again", async () => {
      const { project, theo } = await studio();
      const older = await make('updates', {
        title: 'Week 1',
        project: project.id,
        author: theo.id,
        health: 'at-risk',
        _status: 'published',
      });

      await make('updates', {
        title: 'Week 2',
        project: project.id,
        author: theo.id,
        health: 'off-track',
        _status: 'published',
      });

      expect(await healthOf(project)).toBe('off-track');

      await as(theo).update('updates', older.id, { title: 'Week 1, typo fixed' }, true);
      await as(theo).update('updates', older.id, { _status: 'published' });

      expect(await healthOf(project)).toBe('off-track');
    });
  });

  describe('the overdue job', () => {
    const today = new Date(2026, 11, 10, 9, 0);
    const day = (offset: number) => new Date(today.getTime() + offset * DAY).toISOString();

    const statusOf = async (doc: Doc) =>
      (
        await frogbot.findByID({
          collection: 'invoices',
          id: doc.id,
          depth: 0,
          overrideAccess: true,
          trash: true,
        })
      ).status;

    it('marks every late invoice even when one points at a project in the trash', async () => {
      const { client, maya } = await studio();
      const old = await make('projects', { name: 'Old site', key: 'OLD', client: client.id });
      const stale = await make('invoices', {
        client: client.id,
        project: old.id,
        status: 'sent',
        dueDate: day(-5),
      });

      const late = await make('invoices', { client: client.id, status: 'sent', dueDate: day(-3) });

      await frogbot.update({
        collection: 'projects',
        id: old.id,
        data: { deletedAt: new Date().toISOString() },
        overrideAccess: true,
      } as never);

      await markOverdueInvoices({ req: await frogbot.createRequest(), today });

      expect(await statusOf(stale)).toBe('overdue');
      expect(await statusOf(late)).toBe('overdue');
      expect(await inbox(maya)).toHaveLength(2);
    });

    it('marks a late invoice whose project now belongs to another client', async () => {
      const { client } = await studio();
      const orbit = await make('clients', { name: 'Orbit' });
      const moved = await make('projects', { name: 'App', key: 'APP', client: client.id });
      const invoice = await make('invoices', {
        client: client.id,
        project: moved.id,
        status: 'sent',
        dueDate: day(-2),
      });

      await frogbot.update({
        collection: 'projects',
        id: moved.id,
        data: { client: orbit.id },
        overrideAccess: true,
      } as never);

      await markOverdueInvoices({ req: await frogbot.createRequest(), today });

      expect(await statusOf(invoice)).toBe('overdue');
    });

    it('tells no member about an invoice, even one who owns the client', async () => {
      await person('Ada', ['admin']);
      const theo = await person('Theo', ['member']);

      expect(theo.roles).toEqual(['member']);

      const client = await make('clients', { name: 'Lumen Labs', owner: theo.id });
      const invoice = await make('invoices', {
        client: client.id,
        status: 'sent',
        dueDate: day(-3),
      });

      await markOverdueInvoices({ req: await frogbot.createRequest(), today });

      expect(await statusOf(invoice)).toBe('overdue');
      expect(await inbox(theo)).toEqual([]);
    });

    it("marks sent invoices past due as overdue and tells the client's owner, once", async () => {
      const { client, maya } = await studio();
      const invoice = (status: string, due: number) =>
        make('invoices', { client: client.id, status, dueDate: day(due) });

      const late = await invoice('sent', -3);
      const dueToday = await invoice('sent', 0);
      const paid = await invoice('paid', -3);
      const draft = await invoice('draft', -3);

      const req = await frogbot.createRequest();

      expect(await markOverdueInvoices({ req, today })).toEqual([late.id]);
      expect(await markOverdueInvoices({ req, today })).toEqual([]);

      expect(await statusOf(late)).toBe('overdue');
      expect(await statusOf(dueToday)).toBe('sent');
      expect(await statusOf(paid)).toBe('paid');
      expect(await statusOf(draft)).toBe('draft');
      expect(await inbox(maya)).toEqual([
        expect.objectContaining({
          title: `${late.reference} to Lumen Labs is overdue`,
          link: `/collections/invoices/${late.id}`,
          kind: 'overdue',
        }),
      ]);
    });

    describe('in a time zone far ahead of UTC', () => {
      const zone = process.env.TZ;

      beforeEach(() => {
        process.env.TZ = 'Pacific/Auckland';
      });

      afterEach(() => {
        if (zone === undefined) delete process.env.TZ;
        else process.env.TZ = zone;
      });

      it('goes by the calendar day', async () => {
        const { client } = await studio();
        const morning = new Date('2026-12-10T20:00:00.000Z');
        const invoice = (data: Record<string, unknown>) =>
          make('invoices', { client: client.id, status: 'sent', ...data });

        expect(morning.getDate()).toBe(11);

        const yesterday = await invoice({ dueDate: seedDay(morning, -1) });

        await invoice({ dueDate: seedDay(morning, 0) });

        const req = await frogbot.createRequest({});

        expect(await markOverdueInvoices({ req, today: morning })).toEqual([yesterday.id]);
      });
    });

    it('runs as a task scheduled daily on the frogbot queue', async () => {
      const { client } = await studio();
      const late = await make('invoices', {
        client: client.id,
        status: 'sent',
        dueDate: new Date(Date.now() - 3 * DAY).toISOString(),
      });

      expect(markOverdueTask.schedule).toEqual([{ cron: '0 6 * * *', queue: FROGBOT_QUEUE }]);

      await frogbot.jobs.queue({
        task: 'mark-overdue-invoices',
        queue: FROGBOT_QUEUE,
        input: {},
        overrideAccess: true,
      } as never);

      await frogbot.jobs.run({ queue: FROGBOT_QUEUE, overrideAccess: true });

      const saved = await frogbot.findByID({
        collection: 'invoices',
        id: late.id,
        depth: 0,
        overrideAccess: true,
      });

      expect(saved.status).toBe('overdue');
    });
  });

  it('fires none of the rules while sample records load', async () => {
    const me = await person('Maya', ['admin']);
    const req = Object.assign(await frogbot.createRequest(), { user: me });

    await seed({ req, today: new Date() });

    const { totalDocs } = await frogbot.count({
      collection: 'notifications',
      overrideAccess: true,
    });

    expect(totalDocs).toBe(3);
  });
});

import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBot, FrogBotRequest } from 'frogbot';
import { ensureAutonumbers } from 'frogbot/test';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { homeNumbers } from '../../templates/agency/src/components/home/numbers.js';
import { ProjectsWidget } from '../../templates/agency/src/components/home/ProjectsWidget.js';
import { homeSections } from '../../templates/agency/src/components/home/sections.js';
import { revenue } from '../../templates/agency/src/components/revenue/revenue.js';
import { day as seedDay } from '../../templates/agency/src/seed/dates.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { filesDir, importsDir, mediaDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Doc = { id: number | string; [key: string]: unknown };

const DAY = 86_400_000;
const HOUR = 3600;

const today = new Date(2026, 11, 10, 15, 0);
const day = (offset: number) => new Date(today.getTime() + offset * DAY).toISOString();

describe('agency template Home and Revenue', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'template-agency-home');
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

  const create = (collection: string, data: Record<string, unknown>) =>
    (frogbot.create as (args: object) => Promise<Doc>)({
      collection,
      data,
      depth: 0,
      overrideAccess: true,
    });

  const person = async (name: string, roles: string[]) => ({
    ...(await create('users', {
      email: `${name.toLowerCase()}@example.com`,
      name,
      password: 'frogbot-test',
      roles,
    })),
    collection: 'users' as const,
  });

  const as = async (user: Doc): Promise<FrogBotRequest> =>
    Object.assign(await frogbot.createRequest(), { user });

  async function countReads(slug: 'invoices' | 'tasks', run: () => Promise<unknown>) {
    const { hooks } = frogbot.collections[slug].config;
    const { afterRead } = hooks;
    let reads = 0;

    hooks.afterRead = [
      ...afterRead,
      ({ doc }) => {
        reads += 1;

        return doc;
      },
    ];

    try {
      await run();
    } finally {
      hooks.afterRead = afterRead;
    }

    return reads;
  }

  async function studio() {
    const maya = await person('Maya', ['manager']);
    const theo = await person('Theo', ['member']);
    const lumen = await create('clients', { name: 'Lumen Labs' });
    const orbit = await create('clients', { name: 'Orbit Finance' });
    const project = await create('projects', { name: 'Website', key: 'WEB', client: lumen.id });
    const task = (assignee: Doc, dueDate: string | undefined, completed = false) =>
      create('tasks', {
        title: 'A task',
        project: project.id,
        assignee: assignee.id,
        dueDate,
        completed,
      });

    await task(theo, day(-2));
    await task(theo, day(0));
    await task(theo, undefined);
    await task(theo, day(-5), true);
    await task(maya, day(-1));

    const time = (who: Doc, offset: number, hours: number) =>
      create('time-entries', {
        description: 'Work',
        date: day(offset),
        person: who.id,
        project: project.id,
        duration: hours * HOUR,
      });

    await time(theo, 0, 2);
    await time(theo, -3, 1.5);
    await time(theo, -7, 4);
    await time(theo, -6, 8);
    await time(theo, -11, 3);
    await time(maya, 0, 6);

    const invoice = (client: Doc, status: string, total: number, issued: number, paid?: number) =>
      create('invoices', {
        client: client.id,
        status,
        issueDate: day(issued),
        dueDate: day(issued + 30),
        paidAt: paid === undefined ? undefined : day(paid),
        lines: [{ description: 'Work', hours: 1, rate: total }],
      });

    await invoice(lumen, 'paid', 1000, -50, -40);
    await invoice(lumen, 'paid', 2000, -45, -10);
    await invoice(lumen, 'sent', 4000, -5);
    await invoice(orbit, 'overdue', 8000, -70);
    await invoice(orbit, 'draft', 16_000, -1);
    await invoice(orbit, 'void', 32_000, -20);

    const deal = (stage: string, amount: number, probability: number) =>
      create('deals', { name: 'A deal', client: lumen.id, stage, amount, probability });

    await deal('lead', 10_000, 0.1);
    await deal('proposal', 20_000, 0.5);
    await deal('won', 40_000, 1);
    await deal('lost', 80_000, 0);

    return { maya, theo };
  }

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
      const morning = new Date('2026-12-10T20:00:00.000Z');
      const theo = await person('Theo', ['member']);
      const client = await create('clients', { name: 'Lumen Labs' });
      const project = await create('projects', { name: 'Website', key: 'WEB', client: client.id });
      const task = (dueDate: string) =>
        create('tasks', { title: 'A task', project: project.id, assignee: theo.id, dueDate });

      expect(morning.getDate()).toBe(11);

      await task(seedDay(morning, -1));
      await task(seedDay(morning, 0));

      await create('time-entries', {
        description: 'Work',
        date: seedDay(morning, 0),
        person: theo.id,
        project: project.id,
        duration: 2 * HOUR,
      });

      const numbers = await homeNumbers({
        money: { deals: false, invoices: false },
        req: await as(theo),
        today: morning,
      });

      expect(numbers).toMatchObject({ openTasks: 2, overdueTasks: 1, weekSeconds: 2 * HOUR });
      expect(numbers.dailyHours.at(-1)).toBe(2);
    });
  });

  it("counts a member's own tasks and hours, and leaves the money out", async () => {
    const { theo } = await studio();

    const numbers = await homeNumbers({
      money: { deals: false, invoices: false },
      req: await as(theo),
      today,
    });

    expect(numbers).toMatchObject({
      openTasks: 3,
      overdueTasks: 1,
      weekSeconds: 3.5 * HOUR,
      lastWeekToDateSeconds: 4 * HOUR,
    });
    expect(numbers.dailyHours).toHaveLength(14);
    expect(numbers.dailyHours.at(-1)).toBe(2);
    expect(numbers.dailyHours.reduce((sum, hours) => sum + hours, 0)).toBe(18.5);
    expect(numbers.unpaid).toBeUndefined();
    expect(numbers.pipeline).toBeUndefined();
  });

  it('adds unpaid invoices and the open pipeline for a manager', async () => {
    const { maya } = await studio();

    const numbers = await homeNumbers({
      money: { deals: true, invoices: true },
      req: await as(maya),
      today,
    });

    expect(numbers.openTasks).toBe(1);
    expect(numbers.unpaid).toEqual({ count: 2, overdue: 1, total: 12_000 });
    expect(numbers.pipeline).toEqual({ count: 2, total: 30_000, weighted: 11_000 });
  });

  it("returns no money numbers when asked for them with a member's access", async () => {
    const { theo } = await studio();

    await expect(
      homeNumbers({ money: { deals: true, invoices: true }, req: await as(theo), today }),
    ).rejects.toThrow();
  });

  it('lays Home out with Invoices to chase for a manager and without it for a member', async () => {
    const { maya, theo } = await studio();
    const titles = (user: Doc) =>
      homeSections(user).map(
        ({ data, widgetSlug }) => (data as { title?: string } | undefined)?.title ?? widgetSlug,
      );

    expect(titles(maya)).toEqual([
      'welcome',
      'numbers',
      'My tasks',
      'projects',
      'Meetings today',
      'Invoices to chase',
    ]);
    expect(titles(theo)).toEqual(['welcome', 'numbers', 'My tasks', 'projects', 'Meetings today']);
  });

  it('counts the open, overdue and done tasks of each project without reading a task', async () => {
    const { theo } = await studio();
    const client = await create('clients', { name: 'Harbor' });
    const launch = await create('projects', { name: 'Launch', key: 'LAU', client: client.id });
    const now = Date.now();
    const task = (days: number, data: object = {}) =>
      create('tasks', {
        title: 'A task',
        project: launch.id,
        dueDate: seedDay(new Date(now), days),
        ...data,
      });

    await Promise.all([
      task(-1),
      task(-1, { completed: null }),
      task(-1, { deletedAt: new Date(now).toISOString() }),
      task(-1, { completed: true }),
      task(0),
      task(1),
      task(1),
    ]);

    let html = '';

    const reads = await countReads('tasks', async () => {
      const req = await as(theo);

      html = renderToStaticMarkup(
        await ProjectsWidget({ req } as Parameters<typeof ProjectsWidget>[0]),
      );
    });

    const rows = html.split('<li').slice(1);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Launch');
    expect(rows[0]).toContain('5 open');
    expect(rows[0]).toContain('2 overdue');
    expect(rows[0]).toContain('1 of 6 tasks done');
    expect(rows[1]).toContain('Website');
    expect(rows[1]).toContain('4 open');
    expect(rows[1]).toContain('1 of 5 tasks done');
    expect(reads).toBe(0);
  });

  it('totals revenue without reading an invoice, and leaves out clients in the trash', async () => {
    const { maya } = await studio();
    const { docs } = await frogbot.find({
      collection: 'clients',
      overrideAccess: true,
      where: { name: { equals: 'Orbit Finance' } },
    });

    await frogbot.update({
      collection: 'clients',
      id: docs[0].id,
      data: { deletedAt: new Date().toISOString() },
      overrideAccess: true,
    });

    const req = await as(maya);
    let r: Awaited<ReturnType<typeof revenue>> | undefined;

    const reads = await countReads('invoices', async () => {
      r = await revenue({ req, today });
    });

    expect(r).toMatchObject({ billed: [0, 8000, 3000, 4000], outstanding: 12_000, invoices: 4 });
    expect(r?.clients.map(({ name }) => name)).toEqual(['Lumen Labs']);
    expect(reads).toBe(0);
  });

  it('totals revenue in 30-day periods, skipping drafts and void invoices', async () => {
    const { maya } = await studio();

    const r = await revenue({ req: await as(maya), today });

    expect(r.labels).toEqual(['Sep 11', 'Oct 11', 'Nov 10', 'Dec 10']);
    expect(r.billed).toEqual([0, 8000, 3000, 4000]);
    expect(r.paid).toEqual([0, 0, 1000, 2000]);
    expect(r).toMatchObject({ outstanding: 12_000, overdue: 8000, overdueCount: 1, invoices: 4 });
    expect(r.clients.map(({ id: _id, ...client }) => client)).toEqual([
      { name: 'Orbit Finance', billed: 8000, paid: 0, outstanding: 8000 },
      { name: 'Lumen Labs', billed: 7000, paid: 3000, outstanding: 4000 },
    ]);
  });
});

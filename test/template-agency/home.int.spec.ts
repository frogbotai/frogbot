import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBotInstance, FrogBotRequest } from 'frogbot';
import { ensureAutonumbers } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { homeLayout } from '../../templates/agency/src/components/home/layout.js';
import { homeNumbers } from '../../templates/agency/src/components/home/numbers.js';
import { revenue } from '../../templates/agency/src/components/revenue/revenue.js';
import { isPastDue } from '../../templates/agency/src/days.js';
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
  let frogbot: FrogBotInstance;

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

  const as = (user: Doc): Promise<FrogBotRequest> =>
    frogbot.createRequest({ user } as Partial<FrogBotRequest>);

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
      expect(isPastDue(seedDay(morning, -1), morning)).toBe(true);
      expect(isPastDue(seedDay(morning, 0), morning)).toBe(false);
      expect(isPastDue(undefined, morning)).toBe(false);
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
    const titles = async (user: Doc) =>
      (await homeLayout({ req: await as(user) })).map(
        ({ data, widgetSlug }) => (data as { title?: string } | undefined)?.title ?? widgetSlug,
      );

    expect(await titles(maya)).toEqual([
      'welcome',
      'numbers',
      'My tasks',
      'projects',
      'Meetings today',
      'Invoices to chase',
    ]);
    expect(await titles(theo)).toEqual([
      'welcome',
      'numbers',
      'My tasks',
      'projects',
      'Meetings today',
    ]);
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

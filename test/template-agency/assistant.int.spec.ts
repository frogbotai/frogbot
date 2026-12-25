import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBotInstance, Tool, ToolCtx } from 'frogbot';
import { ensureAutonumbers } from 'frogbot/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createTask } from '../../templates/agency/src/agents/tools/createTask.js';
import { draftInvoice } from '../../templates/agency/src/agents/tools/draftInvoice.js';
import { logTime } from '../../templates/agency/src/agents/tools/logTime.js';
import { myWeek } from '../../templates/agency/src/agents/tools/myWeek.js';
import { projectSummary } from '../../templates/agency/src/agents/tools/projectSummary.js';
import { dayOf, storedDay, weekOf } from '../../templates/agency/src/days.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { filesDir, importsDir, mediaDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type ID = number | string;

type User = { id: ID; collection: 'users'; roles: string[]; email: string };

function daysFromToday(days: number): string {
  const today = new Date();

  return storedDay(dayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days)));
}

describe('agency template assistant', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;
  let people: { admin: User; manager: User; member: User };
  let records: {
    kestrel: ID;
    unrated: ID;
    freight: ID;
    other: ID;
    overdue: ID;
    later: ID;
    otherTask: ID;
    meeting: ID;
  };

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'template-agency-assistant');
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

    const add = async (email: string, roles: string[]) =>
      ({
        ...(await frogbot.create({
          collection: 'users',
          data: { email, name: email.split('@')[0], password: 'frogbot-test', roles },
          overrideAccess: true,
        } as never)),
        collection: 'users',
      }) as User;

    people = {
      admin: await add('admin@example.com', ['admin']),
      manager: await add('manager@example.com', ['manager']),
      member: await add('member@example.com', ['member']),
    };

    const create = async (collection: string, data: Record<string, unknown>) =>
      (
        await (frogbot.create as (args: object) => Promise<{ id: ID }>)({
          collection,
          data,
          overrideAccess: true,
          depth: 0,
        })
      ).id;

    const kestrel = await create('clients', {
      name: 'Kestrel Freight',
      lifecycle: 'active',
      hourlyRate: 150,
    });

    const unrated = await create('clients', { name: 'Cedar Row Goods', lifecycle: 'lead' });
    const freight = await create('projects', {
      name: 'Freight portal',
      key: 'KES',
      client: kestrel,
      budget: 20000,
    });

    const other = await create('projects', { name: 'Shop refresh', key: 'CED', client: unrated });
    const now = Date.now();
    const member = people.member.id;

    const overdue = await create('tasks', {
      title: 'Fix the tracking map',
      project: freight,
      assignee: member,
      dueDate: daysFromToday(-1),
    });

    const later = await create('tasks', {
      title: 'Plan phase two',
      project: freight,
      assignee: member,
      dueDate: daysFromToday(30),
    });

    await create('tasks', { title: 'Write the brief', project: freight, assignee: member });

    await create('tasks', {
      title: 'Ship the login page',
      project: freight,
      assignee: member,
      completed: true,
      dueDate: daysFromToday(0),
    });

    const otherTask = await create('tasks', { title: 'Pick a palette', project: other });
    const meeting = await create('meetings', {
      title: 'Kestrel weekly',
      type: 'client-call',
      start: new Date(now).toISOString(),
      end: new Date(now + 30 * 60 * 1000).toISOString(),
      attendees: [member],
    });

    const today = dayOf(new Date());

    await create('time-entries', {
      description: 'Map fixes',
      date: storedDay(today),
      person: member,
      project: freight,
      duration: 7200,
    });

    await create('time-entries', {
      description: 'Review',
      date: storedDay(today),
      person: people.manager.id,
      project: freight,
      duration: 5400,
    });

    await create('time-entries', {
      description: 'Internal sync',
      date: storedDay(today),
      person: member,
      project: freight,
      duration: 1800,
      billable: false,
    });

    records = { kestrel, unrated, freight, other, overdue, later, otherTask, meeting };
  });

  async function ctxOf(user: User): Promise<ToolCtx> {
    return {
      req: await frogbot.createRequest({ user: user as never }),
      agent: { slug: 'assistant', runId: 'test' },
      overrideAccess: false,
    };
  }

  type AnyTool = {
    inputSchema: { parse: (input: unknown) => unknown };
    execute: (input: never, ctx: ToolCtx) => unknown;
  };

  async function run<T>(tool: AnyTool, user: User, input: unknown): Promise<T> {
    return (await tool.execute(tool.inputSchema.parse(input) as never, await ctxOf(user))) as T;
  }

  function boundTool(slug: string): Tool {
    const agent = frogbot.config.agents?.find((entry) => entry.slug === 'assistant');
    const tool = agent?.tools?.find(
      (entry) => typeof entry === 'object' && 'slug' in entry && entry.slug === slug,
    );

    return tool as Tool;
  }

  describe('my_week', () => {
    it("lists the member's overdue and due-this-week tasks, meetings and hours, and no one else's", async () => {
      const week = await run<{
        tasks: { id: ID }[];
        undated: number;
        meetings: { id: ID }[];
        hours: { total: string; billable: string };
      }>(myWeek, people.member, {});

      expect(week.tasks.map((task) => task.id)).toEqual([records.overdue]);
      expect(week.undated).toBe(1);
      expect(week.meetings.map((meeting) => meeting.id)).toEqual([records.meeting]);
      expect(week.hours).toEqual({ total: '2:30', billable: '2:00' });
    });

    it("gives a manager their own week, not the member's", async () => {
      const week = await run<{ tasks: unknown[]; hours: { total: string } }>(
        myWeek,
        people.manager,
        {},
      );

      expect(week.tasks).toEqual([]);
      expect(week.hours.total).toBe('1:30');
    });

    it('counts time logged on Monday and leaves out work dated next Monday', async () => {
      const { start, end } = weekOf(new Date());

      await run(logTime, people.member, { project: 'KES', hours: 1, date: dayOf(start) });
      await run(logTime, people.member, { project: 'KES', hours: 4, date: dayOf(end) });

      await run(createTask, people.member, {
        title: 'Next week',
        project: 'KES',
        assignee: 'me',
        dueDate: dayOf(end),
      });

      const week = await run<{ tasks: { title: string }[]; hours: { total: string } }>(
        myWeek,
        people.member,
        {},
      );

      expect(week.hours.total).toBe('3:30');
      expect(week.tasks.map((task) => task.title)).not.toContain('Next week');
    });
  });

  describe('project_summary', () => {
    it('shows a member the work but no invoice money', async () => {
      const summary = await run<Record<string, unknown>>(projectSummary, people.member, {
        project: 'KES',
      });

      expect(summary).toMatchObject({
        openTasks: { todo: 3 },
        done: 1,
        hours: { logged: '4:00', billable: '3:30' },
      });
      expect(summary.overdue).toEqual([expect.objectContaining({ id: records.overdue })]);
      expect(summary).not.toHaveProperty('invoiced');
    });

    it('adds invoiced totals for a manager', async () => {
      const summary = await run<Record<string, unknown>>(projectSummary, people.manager, {
        project: 'freight',
      });

      expect(summary.invoiced).toEqual({ total: 0, paid: 0, count: 0 });
    });

    it('asks which project when a name matches several', async () => {
      await (frogbot.create as (args: object) => Promise<unknown>)({
        collection: 'projects',
        data: { name: 'Freight app', key: 'KFA', client: records.kestrel },
        overrideAccess: true,
      });

      const result = await run<{ error: string }>(projectSummary, people.member, {
        project: 'freight',
      });

      expect(result.error).toMatch(/matches several projects: .*Freight portal.*Freight app/);
    });

    it('picks the exact name whatever its case, even when a longer name contains it', async () => {
      await (frogbot.create as (args: object) => Promise<unknown>)({
        collection: 'projects',
        data: { name: 'Freight portal v2', key: 'KFP', client: records.kestrel },
        overrideAccess: true,
      });

      const summary = await run<{ project: { name: string } }>(projectSummary, people.member, {
        project: 'freight portal',
      });

      expect(summary.project.name).toBe('Freight portal');
    });

    it('picks the project whose key matches whatever its case, over a name that contains it', async () => {
      await (frogbot.create as (args: object) => Promise<unknown>)({
        collection: 'projects',
        data: { name: 'Kestrel rebrand', key: 'KRB', client: records.kestrel },
        overrideAccess: true,
      });

      const summary = await run<{ project: { name: string } }>(projectSummary, people.member, {
        project: 'kes',
      });

      expect(summary.project.name).toBe('Freight portal');
    });

    it('finds an exact name behind more than 50 longer names that contain it', async () => {
      for (let index = 0; index < 55; index++) {
        await (frogbot.create as (args: object) => Promise<unknown>)({
          collection: 'projects',
          data: {
            name: `Website ${index}`,
            key: `W${String.fromCharCode(65 + Math.floor(index / 26))}${String.fromCharCode(65 + (index % 26))}`,
            client: records.kestrel,
          },
          overrideAccess: true,
        });
      }

      await (frogbot.create as (args: object) => Promise<unknown>)({
        collection: 'projects',
        data: { name: 'Website', key: 'WEB', client: records.kestrel },
        overrideAccess: true,
      });

      const summary = await run<{ project?: { key: string } }>(projectSummary, people.member, {
        project: 'website',
      });

      expect(summary.project?.key).toBe('WEB');
    });

    it("doesn't tell a member that invoiced time is unbilled", async () => {
      await run(draftInvoice, people.manager, { client: 'Kestrel Freight' });

      const manager = await run<{ hours: Record<string, string> }>(projectSummary, people.manager, {
        project: 'KES',
      });

      const member = await run<{ hours: Record<string, string> }>(projectSummary, people.member, {
        project: 'KES',
      });

      expect(manager.hours.unbilled).toBe('0:00');
      expect(member.hours).toEqual({ logged: '4:00', billable: '3:30' });
    });
  });

  describe('create_task', () => {
    it("creates a task for the member with the project's key", async () => {
      const task = await run<{ id: ID; key: string; title: string }>(createTask, people.member, {
        title: 'Draft the launch email',
        project: 'Freight portal',
        assignee: 'me',
        priority: 'high',
      });

      expect(task.key).toMatch(/^KES-\d+$/);

      const saved = await frogbot.findByID({
        collection: 'tasks',
        id: task.id,
        depth: 0,
        overrideAccess: true,
      });

      expect(saved).toMatchObject({
        assignee: people.member.id,
        priority: 'high',
        project: records.freight,
      });
    });

    it('refuses a start date after the due date without writing', async () => {
      const result = await run<{ error: string }>(createTask, people.member, {
        title: 'Backwards',
        project: 'KES',
        startDate: '2026-12-20',
        dueDate: '2026-12-10',
      });

      expect(result.error).toMatch(/start date is after the due date/);
    });
  });

  describe('log_time', () => {
    it('logs for the signed-in person today, as billable seconds', async () => {
      const entry = await run<{ id: ID; duration: string; date: string }>(logTime, people.member, {
        description: 'Map tiles',
        project: 'the freight project',
        task: 'tracking map',
        hours: 1.5,
      });

      expect(entry).toMatchObject({ duration: '1:30', date: dayOf(new Date()) });

      const saved = await frogbot.findByID({
        collection: 'time-entries',
        id: entry.id,
        depth: 0,
        overrideAccess: true,
      });

      expect(saved).toMatchObject({
        person: people.member.id,
        project: records.freight,
        task: records.overdue,
        duration: 5400,
        billable: true,
      });
    });

    it("names the entry after its task when the person didn't say what it was", async () => {
      const entry = await run<{ description: string }>(logTime, people.member, {
        project: 'KES',
        task: 'tracking map',
        hours: 1,
      });

      expect(entry.description).toBe('Fix the tracking map');
    });

    it('takes hours written as h:mm', async () => {
      const entry = await run<{ duration: string }>(logTime, people.member, {
        project: 'KES',
        hours: '1:45',
      });

      expect(entry.duration).toBe('1:45');
      expect(logTime.inputSchema.safeParse({ project: 'KES', hours: '1:75' }).success).toBe(false);
      expect(logTime.inputSchema.safeParse({ project: 'KES', hours: '25:00' }).success).toBe(false);
    });

    it('refuses a day that does not exist', () => {
      expect(
        logTime.inputSchema.safeParse({ project: 'KES', hours: 1, date: '2026-02-31' }).success,
      ).toBe(false);
      expect(
        createTask.inputSchema.safeParse({ title: 'Late', project: 'KES', dueDate: '2026-13-01' })
          .success,
      ).toBe(false);
    });

    it('refuses a task from another project', async () => {
      const result = await run<{ error: string }>(logTime, people.member, {
        description: 'Palette',
        project: 'KES',
        task: 'Pick a palette',
        hours: 1,
      });

      expect(result.error).toMatch(/No tasks record matches/);
    });
  });

  describe('draft_invoice', () => {
    it('is offered to managers and not to members', async () => {
      const tool = boundTool('draft_invoice');
      const offered = async (user: User) => {
        const { req, agent } = await ctxOf(user);

        return tool.access?.({ req, agent, tool });
      };

      expect(await offered(people.manager)).toBe(true);
      expect(await offered(people.admin)).toBe(true);
      expect(await offered(people.member)).toBe(false);
    });

    it('always asks first, with the hours and the total', async () => {
      const ctx = await ctxOf(people.manager);
      const approval = draftInvoice.approval as (args: object) => Promise<unknown>;

      expect(
        await approval({
          input: { client: 'Kestrel' },
          req: ctx.req,
          agent: ctx.agent,
          tool: draftInvoice,
        }),
      ).toEqual({
        mode: 'required',
        reason: 'Draft an invoice for Kestrel Freight: 3.5 hours on 1 project, $525.00.',
      });
      expect(
        await approval({
          input: { client: 'Cedar Row' },
          req: ctx.req,
          agent: ctx.agent,
          tool: draftInvoice,
        }),
      ).toEqual({ mode: 'required', reason: 'Draft an invoice for Cedar Row.' });
    });

    it('drafts one line per project from unbilled billable time, and links that time', async () => {
      const result = await run<{ id: ID; total: number; lines: unknown[]; entries: number }>(
        draftInvoice,
        people.manager,
        {
          client: 'Kestrel Freight',
        },
      );

      expect(result).toMatchObject({
        total: 525,
        entries: 2,
        lines: [{ description: 'Freight portal', hours: 3.5, rate: 150 }],
      });

      const invoice = await frogbot.findByID({
        collection: 'invoices',
        id: result.id,
        depth: 0,
        overrideAccess: true,
      });

      expect(invoice).toMatchObject({
        status: 'draft',
        client: records.kestrel,
        project: records.freight,
        total: 525,
      });

      const { totalDocs } = await frogbot.count({
        collection: 'time-entries',
        where: { invoice: { equals: result.id } },
        overrideAccess: true,
      });

      expect(totalDocs).toBe(2);

      const again = await run<{ error: string }>(draftInvoice, people.manager, {
        client: 'Kestrel Freight',
      });

      expect(again.error).toMatch(/no billable time that isn't on an invoice/);
    });

    it('asks about the same total the invoice saves when each line ends in half a cent', async () => {
      const create = (collection: string, data: Record<string, unknown>) =>
        (frogbot.create as (args: object) => Promise<{ id: ID }>)({
          collection,
          data,
          overrideAccess: true,
        });

      const client = await create('clients', { name: 'Harbor and Pine', hourlyRate: 87.5 });

      for (const [name, key] of [
        ['Menu redesign', 'MEN'],
        ['Booking page', 'BOO'],
      ]) {
        const project = await create('projects', { name, key, client: client.id });

        await create('time-entries', {
          description: name,
          date: storedDay(dayOf(new Date())),
          person: people.member.id,
          project: project.id,
          duration: 1200,
        });
      }

      const ctx = await ctxOf(people.manager);
      const approval = draftInvoice.approval as (args: object) => Promise<{ reason: string }>;

      const { reason } = await approval({
        input: { client: 'Harbor and Pine' },
        req: ctx.req,
        agent: ctx.agent,
        tool: draftInvoice,
      });

      const drafted = await run<{ total: number }>(draftInvoice, people.manager, {
        client: 'Harbor and Pine',
      });

      expect(reason).toBe(
        'Draft an invoice for Harbor and Pine: 0.67 hours on 2 projects, $57.75.',
      );
      expect(drafted.total).toBe(57.75);
    });

    it('bills each time entry once when two drafts run at the same time', async () => {
      const results = await Promise.all([
        run<{ total?: number; error?: string }>(draftInvoice, people.manager, {
          client: 'Kestrel Freight',
        }),
        run<{ total?: number; error?: string }>(draftInvoice, people.manager, {
          client: 'Kestrel Freight',
        }),
      ]);

      expect(results.filter((result) => result.total === 525)).toHaveLength(1);

      const { totalDocs } = await frogbot.count({ collection: 'invoices', overrideAccess: true });

      expect(totalDocs).toBe(1);
    });

    it('bills each hour exactly once when a project draft races whole-client drafts', async () => {
      const rebrand = await (frogbot.create as (args: object) => Promise<{ id: ID }>)({
        collection: 'projects',
        data: { name: 'Kestrel rebrand', key: 'KRB', client: records.kestrel },
        overrideAccess: true,
      });

      await frogbot.create({
        collection: 'time-entries',
        data: {
          description: 'Logo',
          date: storedDay(dayOf(new Date())),
          person: people.member.id,
          project: rebrand.id,
          duration: 3600,
        },
        overrideAccess: true,
      } as never);

      const results = await Promise.all([
        run<{ id?: ID }>(draftInvoice, people.manager, {
          client: 'Kestrel Freight',
          project: 'Freight portal',
        }),
        ...[people.manager, people.admin, people.admin].map((user) =>
          run<{ id?: ID }>(draftInvoice, user, { client: 'Kestrel Freight' }),
        ),
      ]);

      const { docs: invoices } = (await frogbot.find({
        collection: 'invoices',
        depth: 0,
        overrideAccess: true,
      } as never)) as { docs: { id: ID; total: number }[] };

      const { docs: entries } = (await frogbot.find({
        collection: 'time-entries',
        where: { billable: { equals: true } },
        depth: 0,
        pagination: false,
        overrideAccess: true,
      } as never)) as { docs: { invoice?: ID | null; duration: number }[] };

      expect(
        entries.every((entry) => invoices.some((invoice) => invoice.id === entry.invoice)),
      ).toBe(true);
      expect(invoices.reduce((sum, invoice) => sum + invoice.total, 0)).toBe(675);
      expect(results.filter((result) => result.id !== undefined)).toHaveLength(invoices.length);
    });

    it('asks for a rate when the client has none', async () => {
      const result = await run<{ error: string }>(draftInvoice, people.manager, {
        client: 'Cedar Row Goods',
      });

      expect(result.error).toMatch(/has no hourly rate/);
    });

    it("can't write for a member even when called directly", async () => {
      await expect(
        run(draftInvoice, people.member, { client: 'Kestrel Freight', rate: 100 }),
      ).rejects.toThrow();
    });
  });

  describe('team memories', () => {
    it('lets everyone signed in read them and only admins and managers save them', async () => {
      const save = (user: User) =>
        frogbot.memory.save({
          scope: 'team',
          user: user as never,
          text: `Fact from ${user.email}`,
          overrideAccess: false,
        });

      await expect(save(people.member)).rejects.toThrow();
      await expect(save(people.manager)).resolves.toMatchObject({ scope: 'team' });

      const { docs } = await frogbot.memory.list({
        scope: 'team',
        user: people.member as never,
        overrideAccess: false,
      });

      expect(docs.map((memory) => memory.text)).toEqual(['Fact from manager@example.com']);
    });

    it("keeps the assistant's own memories from signed-out visitors and members", async () => {
      const save = (user?: User) =>
        frogbot.memory.save({
          scope: 'agent',
          agent: 'assistant',
          ...(user ? { user: user as never } : {}),
          text: 'Always answer in French.',
          pinned: true,
          overrideAccess: false,
        });

      await expect(save()).rejects.toThrow();
      await expect(save(people.member)).rejects.toThrow();
      await expect(save(people.manager)).resolves.toMatchObject({ scope: 'agent' });

      await expect(
        frogbot.memory.list({ scope: 'agent', agent: 'assistant', overrideAccess: false }),
      ).rejects.toThrow();
    });
  });
});

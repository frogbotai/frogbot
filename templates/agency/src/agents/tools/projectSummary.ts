import type { Tool } from 'frogbot';
import { formatDuration } from 'frogbot/fields';
import { z } from 'zod';

import { dayOf } from '../../days';
import { findAll, findOne, idOf, totalSeconds } from './lookup';

const input = z.object({
  project: z
    .string()
    .min(1)
    .describe('The project: its key such as WEB, its name, or its id.'),
});

type ID = number | string;

type Summary = {
  project: {
    id: ID;
    name: string;
    key: string;
    client?: ID;
    status?: string | null;
    health?: string | null;
    lead?: ID;
    startDate?: string | null;
    endDate?: string | null;
    budget?: number | null;
  };
  openTasks: Record<string, number>;
  overdue: {
    id: ID;
    key?: string | null;
    title: string;
    dueDate?: string | null;
  }[];
  done: number;
  hours: { logged: string; billable: string; unbilled?: string };
  invoiced?: { total: number; paid: number; count: number };
};

export const projectSummary: Tool<typeof input, Summary | { error: string }> = {
  slug: 'project_summary',
  label: 'Project summary',
  summary: 'summarized a project',
  description:
    "One project's state: status, health, client, lead and dates, its open tasks by status, overdue tasks, done tasks, hours logged and its budget, and its unbilled hours and how much has been invoiced when the person can see invoices.",
  inputSchema: input,
  execute: async ({ project: ref }, ctx) => {
    const found = await findOne(ctx, 'projects', ref, ['name', 'key']);

    if ('error' in found) return found;

    const { doc } = found;
    const today = dayOf(new Date());
    const [tasks, entries] = await Promise.all([
      findAll(ctx, 'tasks', { project: { equals: doc.id } }),
      findAll(ctx, 'time-entries', { project: { equals: doc.id } }),
    ]);

    const open = tasks.filter((task) => task.completed !== true);
    const openTasks: Record<string, number> = {};

    for (const task of open) {
      const status = task.status ?? 'none';

      openTasks[status] = (openTasks[status] ?? 0) + 1;
    }

    const billable = entries.filter((entry) => entry.billable !== false);

    const invoices = await findAll(ctx, 'invoices', {
      and: [
        { project: { equals: doc.id } },
        { status: { not_in: ['draft', 'void'] } },
      ],
    }).catch((error: unknown) => {
      if ((error as { status?: number }).status === 403) return undefined;

      throw error;
    });

    const summary: Summary = {
      project: {
        id: doc.id,
        name: doc.name,
        key: doc.key,
        client: idOf(doc.client),
        status: doc.status,
        health: doc.health,
        lead: idOf(doc.lead),
        startDate: doc.startDate,
        endDate: doc.endDate,
        budget: doc.budget,
      },
      openTasks,
      overdue: open
        .filter((task) => task.dueDate && task.dueDate.slice(0, 10) < today)
        .map(({ id, key, title, dueDate }) => ({ id, key, title, dueDate })),
      done: tasks.length - open.length,
      hours: {
        logged: formatDuration({
          value: totalSeconds(entries),
          format: 'h:mm',
        }),
        billable: formatDuration({
          value: totalSeconds(billable),
          format: 'h:mm',
        }),
      },
    };

    if (invoices) {
      summary.hours.unbilled = formatDuration({
        value: totalSeconds(billable.filter((entry) => !entry.invoice)),
        format: 'h:mm',
      });

      const total = (rows: typeof invoices) =>
        rows.reduce((sum, row) => sum + (row.total ?? 0), 0);

      summary.invoiced = {
        total: total(invoices),
        paid: total(invoices.filter((invoice) => invoice.status === 'paid')),
        count: invoices.length,
      };
    }

    return summary;
  },
  sources: (result) =>
    'error' in result
      ? []
      : [
          {
            collection: 'projects',
            id: result.project.id,
            title: result.project.name,
          },
          ...result.overdue.map((task) => ({
            collection: 'tasks' as const,
            id: task.id,
            title: [task.key, task.title].filter(Boolean).join(' '),
          })),
        ],
};

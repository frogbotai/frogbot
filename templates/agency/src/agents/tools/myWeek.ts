import type { Tool, Where } from 'frogbot';
import { formatDuration } from 'frogbot/fields';
import { z } from 'zod';

import { dayOf, weekOf } from '../../days';
import { findAll, totalSeconds } from './lookup';

const input = z.object({});

type ID = number | string;

type MyWeek = {
  week: { from: string; to: string };
  tasks: {
    id: ID;
    key?: string | null;
    title: string;
    status?: string | null;
    dueDate?: string | null;
  }[];
  undated: number;
  meetings: {
    id: ID;
    title: string;
    type?: string | null;
    start: string;
    end?: string | null;
  }[];
  hours: { total: string; billable: string };
};

export const myWeek: Tool<typeof input, MyWeek | { error: string }> = {
  slug: 'my_week',
  label: 'My week',
  summary: 'looked at your week',
  description:
    'The signed-in person\'s week: their open tasks that are overdue or due this week, how many open tasks have no due date, the meetings they attend this week, and the hours they logged this week. Use it for questions such as "what\'s on my plate?".',
  inputSchema: input,
  execute: async (_, ctx) => {
    const me = ctx.req.user?.id;

    if (me === undefined) {
      return { error: 'Nobody is signed in, so there is no "my week".' };
    }

    const { start, end } = weekOf(new Date());
    const from = start.toISOString();
    const before = end.toISOString();
    const days = {
      from: `${dayOf(start)}T00:00:00.000Z`,
      before: `${dayOf(end)}T00:00:00.000Z`,
    };

    const mine: Where[] = [
      { assignee: { equals: me } },
      { completed: { not_equals: true } },
    ];

    const [tasks, undated, meetings, entries] = await Promise.all([
      findAll(
        ctx,
        'tasks',
        { and: [...mine, { dueDate: { less_than: days.before } }] },
        { sort: 'dueDate' },
      ),
      findAll(ctx, 'tasks', { and: [...mine, { dueDate: { exists: false } }] }),
      findAll(
        ctx,
        'meetings',
        {
          and: [
            { attendees: { in: [me] } },
            { start: { greater_than_equal: from } },
            { start: { less_than: before } },
          ],
        },
        { sort: 'start' },
      ),
      findAll(ctx, 'time-entries', {
        and: [
          { person: { equals: me } },
          { date: { greater_than_equal: days.from } },
          { date: { less_than: days.before } },
        ],
      }),
    ]);

    return {
      week: { from: dayOf(start), to: dayOf(new Date(end.getTime() - 1)) },
      tasks: tasks.map(({ id, key, title, status, dueDate }) => ({
        id,
        key,
        title,
        status,
        dueDate,
      })),
      undated: undated.length,
      meetings: meetings.map(({ id, title, type, start, end }) => ({
        id,
        title,
        type,
        start,
        end,
      })),
      hours: {
        total: formatDuration({ value: totalSeconds(entries), format: 'h:mm' }),
        billable: formatDuration({
          value: totalSeconds(
            entries.filter((entry) => entry.billable !== false),
          ),
          format: 'h:mm',
        }),
      },
    };
  },
  sources: (result) =>
    'error' in result
      ? []
      : result.tasks.map((task) => ({
          collection: 'tasks' as const,
          id: task.id,
          title: [task.key, task.title].filter(Boolean).join(' '),
        })),
};

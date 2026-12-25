import type { Tool } from 'frogbot';
import { formatDuration } from 'frogbot/fields';
import { z } from 'zod';

import { dayOf, storedDay } from '../../days';
import { findOne } from './lookup';
import { daySchema } from './time';

const input = z.object({
  description: z
    .string()
    .min(1)
    .max(300)
    .optional()
    .describe(
      "What the time was spent on. Leave out to use the task's title, or the project's.",
    ),
  project: z
    .string()
    .min(1)
    .describe('The project: its key such as WEB, its name, or its id.'),
  task: z
    .string()
    .optional()
    .describe(
      'A task in that project: its key such as WEB-12, its title, or its id.',
    ),
  hours: z
    .union([
      z.number(),
      z
        .string()
        .regex(/^\d{1,2}:[0-5]\d$/)
        .transform((value) => {
          const [hours, minutes] = value.split(':').map(Number);

          return hours + minutes / 60;
        }),
    ])
    .pipe(z.number().positive().max(24))
    .describe(
      'Hours spent, as a decimal such as 1.5 or as h:mm such as "1:30".',
    ),
  date: daySchema
    .optional()
    .describe('The day as YYYY-MM-DD. Leave out for today.'),
  billable: z.boolean().optional().describe('Leave out for billable.'),
});

type Logged = {
  id: number | string;
  description: string;
  project: string;
  task?: string;
  date: string;
  duration: string;
  billable: boolean;
};

export const logTime: Tool<typeof input, Logged | { error: string }> = {
  slug: 'log_time',
  label: 'Log time',
  summary: 'logged time',
  description:
    'Logs a block of time for the signed-in person on a project, and optionally one of its tasks. Time is always logged as the person in the chat, never for a teammate.',
  inputSchema: input,
  execute: async (
    {
      project: projectRef,
      task: taskRef,
      hours,
      date,
      billable = true,
      description: said,
    },
    ctx,
  ) => {
    const person = ctx.req.user?.id;

    if (person === undefined) {
      return { error: 'Nobody is signed in to log time for.' };
    }

    const project = await findOne(ctx, 'projects', projectRef, ['name', 'key']);

    if ('error' in project) return project;

    const task = taskRef
      ? await findOne(ctx, 'tasks', taskRef, ['title', 'key'], {
          project: { equals: project.doc.id },
        })
      : undefined;

    if (task && 'error' in task) return task;

    const description =
      said ?? (task ? task.doc.title : `Work on ${project.doc.name}`);

    const day = date ?? dayOf(new Date());
    const duration = Math.round(hours * 3600);
    const entry = await ctx.req.frogbot.create({
      collection: 'time-entries',
      data: {
        description,
        date: storedDay(day),
        person,
        project: project.doc.id,
        ...(task ? { task: task.doc.id } : {}),
        duration,
        billable,
      },
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
    });

    return {
      id: entry.id,
      description,
      project: project.doc.name,
      ...(task ? { task: task.doc.key ?? task.doc.title } : {}),
      date: day,
      duration: formatDuration({ value: duration, format: 'h:mm' }),
      billable,
    };
  },
  sources: (result) =>
    'error' in result
      ? []
      : [
          {
            collection: 'time-entries',
            id: result.id,
            title: result.description,
          },
        ],
};

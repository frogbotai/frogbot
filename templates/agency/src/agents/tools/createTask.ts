import type { Tool } from 'frogbot';
import { z } from 'zod';

import { storedDay } from '../../days';
import { findOne, findPerson } from './lookup';
import { daySchema } from './time';

const day = daySchema.describe('A day as YYYY-MM-DD.');

const input = z.object({
  title: z.string().min(1).max(300),
  project: z
    .string()
    .min(1)
    .describe('The project: its key such as WEB, its name, or its id.'),
  assignee: z
    .string()
    .optional()
    .describe(
      'Who does it: a teammate\'s name or email, or "me". Leave out for nobody.',
    ),
  status: z
    .enum(['backlog', 'todo', 'in-progress', 'in-review', 'done'])
    .optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  startDate: day.optional(),
  dueDate: day.optional(),
  description: z.string().max(5000).optional(),
});

type Created = {
  id: number | string;
  key?: string | null;
  title: string;
  project: string;
};

export const createTask: Tool<typeof input, Created | { error: string }> = {
  slug: 'create_task',
  label: 'Create task',
  summary: 'created a task',
  description:
    'Creates a task in a project, as the signed-in person. The task gets its key, such as WEB-12, from the project. Ask for the project when the person did not say which.',
  inputSchema: input,
  execute: async (
    { project: projectRef, assignee: assigneeRef, ...fields },
    ctx,
  ) => {
    if (
      fields.startDate &&
      fields.dueDate &&
      fields.startDate > fields.dueDate
    ) {
      return { error: 'The start date is after the due date.' };
    }

    const project = await findOne(ctx, 'projects', projectRef, ['name', 'key']);

    if ('error' in project) return project;

    const assignee = assigneeRef
      ? await findPerson(ctx, assigneeRef)
      : undefined;

    if (assignee && 'error' in assignee) return assignee;

    const task = await ctx.req.frogbot.create({
      collection: 'tasks',
      data: {
        ...fields,
        ...(fields.startDate ? { startDate: storedDay(fields.startDate) } : {}),
        ...(fields.dueDate ? { dueDate: storedDay(fields.dueDate) } : {}),
        project: project.doc.id,
        ...(assignee ? { assignee: assignee.doc.id } : {}),
      },
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
    });

    return {
      id: task.id,
      key: task.key,
      title: task.title,
      project: project.doc.name,
    };
  },
  sources: (result) =>
    'error' in result
      ? []
      : [
          {
            collection: 'tasks',
            id: result.id,
            title: [result.key, result.title].filter(Boolean).join(' '),
          },
        ],
};

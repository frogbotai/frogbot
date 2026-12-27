import type { Tool } from 'frogbot';
import { z } from 'zod';

const input = z.object({
  tasks: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        prompt: z
          .string()
          .min(1)
          .describe(
            'Everything the worker needs, because it sees nothing else.',
          ),
      }),
    )
    .min(1)
    .max(4),
});

export const startTasks: Tool<
  typeof input,
  { tasks: { id: string; title: string }[] }
> = {
  slug: 'start_tasks',
  label: 'Start tasks',
  description:
    'Start one to four separate coding tasks. Each runs in the background, in its own chat and its own fresh VM, and shows on the Tasks board. Returns at once, before the work is done.',
  inputSchema: input,
  component: '/components/TasksCard#TasksCard',
  ownRow: true,
  async execute({ tasks }, { overrideAccess, req }) {
    const started = [];

    for (const data of tasks) {
      const { id, title } = await req.frogbot.create({
        collection: 'tasks',
        data,
        overrideAccess,
        req,
      });

      started.push({ id: String(id), title });
    }

    return { tasks: started };
  },
};

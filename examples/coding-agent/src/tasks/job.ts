import type { DocID, FrogBotRequest, TaskConfig } from 'frogbot';

type DoTask = { input: { taskId: string }; output: Record<string, never> };

const CHATS = 'chats';

/** Runs the worker on one task, as the person who created it, so the VM is theirs. */
export const doTask: TaskConfig<DoTask> = {
  slug: 'do-task',
  inputSchema: [{ name: 'taskId', type: 'text', required: true }],
  retries: 0,
  async handler({ input, req }) {
    const { frogbot } = req;
    const id = input.taskId;

    const update = (data: Record<string, unknown>) =>
      frogbot.update({ collection: 'tasks', id, data, overrideAccess: true });

    const task = await frogbot.findByID({
      collection: 'tasks',
      id,
      depth: 0,
      overrideAccess: true,
    });

    const user = await frogbot.findByID({
      collection: 'users',
      id: task.createdBy as DocID,
      overrideAccess: true,
    });

    const as = Object.assign(Object.create(req) as FrogBotRequest, {
      user: { ...user, collection: 'users' },
    });

    try {
      const chat = await frogbot.create({
        collection: CHATS,
        data: { title: task.title, agent: 'worker', user: user.id },
        overrideAccess: true,
      });

      await update({
        status: 'working',
        activity: 'Starting a VM',
        chat: String(chat.id),
      });

      const { text } = await frogbot.agents.worker.generate({
        prompt: task.prompt,
        chatId: chat.id,
        req: as,
      });

      await update({ status: 'done', activity: 'Finished', result: text });
    } catch (error) {
      frogbot.logger.error({ err: error, taskId: id }, 'A task failed');

      await update({
        status: 'failed',
        activity:
          error instanceof Error ? error.message.slice(0, 200) : 'Failed',
      });
    }

    return { output: {} };
  },
};

import type { Tool } from 'frogbot';
import { z } from 'zod';

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { opened, open };
}

/** What the tools did, for the spec to read, and the gates it opens. */
export const work = {
  /** One entry per `slow_task` call. */
  slowCalls: [] as string[],
  slowGate: gate(),
  /** One entry per `run_command` call, with its `toolCallId`. */
  commandCalls: [] as string[],
  /** One run per `toolCallId`: a second call with the same id joins the first run. */
  commandRuns: new Map<string, Promise<string>>(),
  commandGate: gate(),
  reset() {
    this.slowCalls.length = 0;
    this.slowGate = gate();
    this.commandCalls.length = 0;
    this.commandRuns.clear();
    this.commandGate = gate();
  },
};

const taskInput = z.object({ task: z.string() });

export const slowTask: Tool<typeof taskInput, string> = {
  slug: 'slow_task',
  description: 'Do a slow task.',
  inputSchema: taskInput,
  execute: async ({ task }) => {
    work.slowCalls.push(task);
    await work.slowGate.opened;

    return `Did ${task}.`;
  },
};

const commandInput = z.object({ command: z.string() });

export const runCommand: Tool<typeof commandInput, string> = {
  slug: 'run_command',
  description: 'Run a command.',
  inputSchema: commandInput,
  resumable: true,
  execute: ({ command }, ctx) => {
    const id = ctx.agent.toolCallId!;

    work.commandCalls.push(id);

    const run =
      work.commandRuns.get(id) ?? work.commandGate.opened.then(() => `Ran ${command} once.`);

    work.commandRuns.set(id, run);

    return run;
  },
};

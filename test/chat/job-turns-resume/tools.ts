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
  /** One entry per `quick_lookup` call. */
  lookupCalls: [] as string[],
  /** How often `deploy_command`'s approval rule ran. The first run waits for `approvalGate`. */
  approvalChecks: 0,
  approvalGate: gate(),
  /** One entry per `deploy_command` call that ran, with its `toolCallId`. */
  deployCalls: [] as string[],
  /** When set, the next assistant message create waits for `saveGate`. */
  blockNextReplySave: false,
  saveBlocked: false,
  saveGate: gate(),
  reset() {
    this.slowCalls.length = 0;
    this.slowGate = gate();
    this.commandCalls.length = 0;
    this.commandRuns.clear();
    this.commandGate = gate();
    this.lookupCalls.length = 0;
    this.approvalChecks = 0;
    this.approvalGate = gate();
    this.deployCalls.length = 0;
    this.blockNextReplySave = false;
    this.saveBlocked = false;
    this.saveGate = gate();
  },
  openAll() {
    this.slowGate.open();
    this.commandGate.open();
    this.approvalGate.open();
    this.saveGate.open();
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

export const quickLookup: Tool<typeof taskInput, string> = {
  slug: 'quick_lookup',
  description: 'Look something up.',
  inputSchema: taskInput,
  execute: ({ task }) => {
    work.lookupCalls.push(task);

    return `Found ${task}.`;
  },
};

/** Resumable, and a person approves every call. */
export const deployCommand: Tool<typeof commandInput, string> = {
  slug: 'deploy_command',
  description: 'Deploy.',
  inputSchema: commandInput,
  resumable: true,
  approval: async (): Promise<'required'> => {
    work.approvalChecks++;

    if (work.approvalChecks === 1) await work.approvalGate.opened;

    return 'required';
  },
  execute: ({ command }, ctx) => {
    work.deployCalls.push(ctx.agent.toolCallId!);

    return `Deployed ${command}.`;
  },
};

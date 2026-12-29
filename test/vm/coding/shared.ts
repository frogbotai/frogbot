import type { VMAccessArgs } from 'frogbot/vm';
import { fakeVMAdapter } from 'frogbot/vm/testing';

export const usersSlug = 'users';

/** What the app's access functions answer; each test sets its own. */
export const policy: {
  read?: (args: VMAccessArgs) => boolean;
  write?: (args: VMAccessArgs) => boolean;
} = {};

/** Every shell command the fake VM ran, with its env and directory. */
export const ran: { command: string; cwd: string; env: Record<string, string> }[] = [];

const BIG_LINE = 'x'.repeat(99);

/** `huge` prints this many 100-byte lines, about 4 MiB, then one error line. */
export const HUGE_LINES = 40_000;

/** The fake VM reads the command passed to the shell selector as $1. */
export const vm = fakeVMAdapter({
  capabilities: { watch: false },
  access: {
    read: (args) => policy.read?.(args) ?? false,
    write: (args) => policy.write?.(args) ?? false,
  },
  handler: async ({ argv, cwd, env }) => {
    if (argv[0] !== 'sh' || argv[1] !== '-c' || argv[3] !== 'sh') return undefined;

    const command = argv[4] ?? '';

    ran.push({ command, cwd, env });

    if (command === 'build') {
      const lines = Array.from({ length: 2_048 }, (_, index) => `${index + 1} ${BIG_LINE}`);

      return { stdout: `${lines.join('\n')}\n`, stderr: 'error TS2304: last line\n', code: 2 };
    }

    if (command === 'huge') {
      const lines = Array.from({ length: HUGE_LINES }, (_, index) => `${index + 1} ${BIG_LINE}`);

      return { stdout: `${lines.join('\n')}\n`, stderr: 'error: last line\n', code: 1 };
    }

    if (command === 'progress') {
      return { stdout: '\u001b[32mgreen\u001b[0m\n10%\r50%\r100%\ndone\n' };
    }

    if (command.startsWith('wait ')) {
      await new Promise((resolve) => setTimeout(resolve, Number(command.slice(5))));

      return { stdout: 'finished\n' };
    }

    if (command === 'hang') return new Promise(() => undefined);

    return { stdout: `${command}\n` };
  },
});

import { frogbotError } from 'frogbot';
import type { VMDriver, VMExec, VMExecExit, VMExecRead } from 'frogbot/vm';

import type { SmolvmExecSession, SmolvmMachineClient } from './client.js';
import { smolvmFiles } from './files.js';
import { isSmolvmError } from './http.js';

const TIMEOUT_CODE = 124;

const KILLED_CODE = 137;

const MAX_WAIT = 60;

const EXEC_ID = /^[\w-]{8,64}$/;

export type SmolvmDriverOptions = {
  /** Where relative paths start. Defaults to `/workspace`, smolvm's working directory. */
  cwd?: string;
  /** Reaches a port in the machine. `smolvmAdapter` passes one that publishes the port on the server. */
  endpoint?: VMDriver['endpoint'];
};

function exitOf(
  session: SmolvmExecSession,
  { killed, timed }: { killed: boolean; timed: boolean },
): VMExecExit {
  if (killed) return { code: session.exitCode ?? KILLED_CODE, reason: 'killed' };
  if (session.exitCode === undefined) return { code: -1, reason: 'error' };
  if (timed && session.exitCode === TIMEOUT_CODE) return { code: TIMEOUT_CODE, reason: 'timeout' };

  return { code: session.exitCode };
}

function readOf(
  session: SmolvmExecSession,
  flags: { killed: boolean; timed: boolean },
): VMExecRead {
  return {
    chunks: session.output.map(({ data, offset, stream }) => ({
      offset,
      stream,
      data: new Uint8Array(Buffer.from(data, 'base64')),
    })),
    next: session.next,
    ...(session.lost ? { lost: session.lost } : {}),
    ...(session.done ? { exit: exitOf(session, flags) } : {}),
  };
}

function notFound(execId: string): never {
  throw frogbotError(
    'vm.not-found',
    `No exec session '${execId}': it ended and was collected, or the host restarted.`,
  );
}

function smolvmExec(client: SmolvmMachineClient): VMExec {
  const killed = new Set<string>();
  const timed = new Set<string>();
  const flags = (execId: string) => ({ killed: killed.has(execId), timed: timed.has(execId) });

  return {
    async start({ command, cwd, env, execId, stdin, timeoutMs, tty }) {
      if (!EXEC_ID.test(execId)) {
        throw frogbotError('vm.invalid', `execId '${execId}' must be 8 to 64 of A-Z a-z 0-9 _ -.`);
      }

      if (timeoutMs !== undefined) timed.add(execId);

      try {
        await client.execs.start({
          execId,
          command,
          autoStart: false,
          ...(cwd ? { cwd } : {}),
          ...(env ? { env } : {}),
          ...(timeoutMs === undefined
            ? {}
            : { timeoutSeconds: Math.max(1, Math.ceil(timeoutMs / 1_000)) }),
          ...(stdin ? { interactive: true } : {}),
          ...(tty ? { tty: true, cols: tty.cols, rows: tty.rows } : {}),
        });
      } catch (error) {
        if (isSmolvmError(error, 409) && /already ran/.test(error.message)) return;
        if (isSmolvmError(error, 409) && /not running/.test(error.message)) {
          throw frogbotError('vm.not-running', `The machine '${client.machine}' isn't running.`);
        }

        throw error;
      }
    },
    async read({ after, execId, signal, waitMs }) {
      try {
        const session = await client.execs.read({
          execId,
          after,
          ...(waitMs ? { wait: Math.min(MAX_WAIT, Math.ceil(waitMs / 1_000)) } : {}),
          ...(signal ? { signal } : {}),
        });

        return readOf(session, flags(execId));
      } catch (error) {
        if (!isSmolvmError(error, 404)) throw error;
        if (killed.has(execId)) {
          return { chunks: [], next: after, exit: { code: KILLED_CODE, reason: 'killed' } };
        }

        return notFound(execId);
      }
    },
    async write({ data, eof, execId, seq }) {
      await client.execs.stdin({ execId, seq: seq + 1, data, ...(eof ? { eof } : {}) });
    },
    resize: (args) => client.execs.resize(args),
    async kill({ execId }) {
      killed.add(execId);

      try {
        await client.execs.delete({ execId });
      } catch (error) {
        if (!isSmolvmError(error, 404)) throw error;
      }
    },
    async list() {
      return (await client.execs.list()).map(({ execId, state, tty }) => ({
        execId,
        running: state !== 'exited',
        tty,
      }));
    },
  };
}

/** A `VMDriver` over one machine's exec sessions and file routes. */
export function smolvmDriver(
  client: SmolvmMachineClient,
  options: SmolvmDriverOptions = {},
): VMDriver {
  const cwd = options.cwd ?? '/workspace';

  return {
    cwd,
    exec: smolvmExec(client),
    files: smolvmFiles(client, cwd),
    ...(options.endpoint ? { endpoint: options.endpoint } : {}),
    close: () => Promise.resolve(),
  };
}

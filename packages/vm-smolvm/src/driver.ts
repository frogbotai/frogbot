import { createHash } from 'node:crypto';
import { posix } from 'node:path';

import { frogbotError } from 'frogbot';
import type { VMDriver, VMExec, VMExecExit, VMExecRead } from 'frogbot/vm';

import type { SmolvmExecSession, SmolvmMachineClient } from './client.js';
import { smolvmFiles } from './files.js';
import { isSmolvmError } from './http.js';

const TIMEOUT_CODE = 124;

const KILLED_CODE = 137;

const MAX_WAIT = 60;

const EXEC_ID = /^[\w-]{8,64}$/;

function smolvmId(execId: string): string {
  return EXEC_ID.test(execId)
    ? execId
    : `fb_${createHash('sha256').update(execId).digest('base64url')}`;
}

export type SmolvmDriverOptions = {
  /** Where relative paths start. Defaults to `/workspace`, smolvm's working directory. */
  cwd?: string;
  /** Reaches a port in the machine. `smolvmAdapter` passes one that publishes the port on the server. */
  endpoint?: VMDriver['endpoint'];
};

function exitOf(
  session: SmolvmExecSession,
  { killed, timedOut }: { killed: boolean; timedOut: boolean },
): VMExecExit {
  if (killed) return { code: session.exitCode ?? KILLED_CODE, reason: 'killed' };
  if (session.exitCode === undefined) return { code: -1, reason: 'error' };
  if (timedOut && session.exitCode === TIMEOUT_CODE) {
    return { code: TIMEOUT_CODE, reason: 'timeout' };
  }

  return { code: session.exitCode };
}

function readOf(
  session: SmolvmExecSession,
  flags: { killed: boolean; timedOut: boolean },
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

function smolvmExec(client: SmolvmMachineClient, workdir: string): VMExec {
  const killed = new Set<string>();
  const deadlines = new Map<string, number>();
  const named = new Map<string, string>();

  function flagsOf(execId: string, { done }: SmolvmExecSession) {
    const timedOut = performance.now() >= (deadlines.get(execId) ?? Infinity);

    if (done && !timedOut) deadlines.set(execId, Infinity);

    return { killed: killed.has(execId), timedOut };
  }

  function idOf(execId: string): string {
    const id = smolvmId(execId);

    named.set(id, execId);

    return id;
  }

  return {
    async start({ command, cwd, env, execId, stdin, timeoutMs, tty }) {
      const timeoutSeconds =
        timeoutMs === undefined ? undefined : Math.max(1, Math.ceil(timeoutMs / 1_000));

      if (timeoutSeconds !== undefined && !deadlines.has(execId)) {
        deadlines.set(execId, performance.now() + timeoutSeconds * 1_000);
      }

      try {
        await client.execs.start({
          execId: idOf(execId),
          command,
          autoStart: false,
          cwd: posix.resolve('/', workdir, cwd ?? '.'),
          ...(env ? { env } : {}),
          ...(timeoutSeconds === undefined ? {} : { timeoutSeconds }),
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
          execId: idOf(execId),
          after,
          ...(waitMs ? { wait: Math.min(MAX_WAIT, Math.ceil(waitMs / 1_000)) } : {}),
          ...(signal ? { signal } : {}),
        });

        return readOf(session, flagsOf(execId, session));
      } catch (error) {
        if (!isSmolvmError(error, 404)) throw error;
        if (killed.has(execId)) {
          return { chunks: [], next: after, exit: { code: KILLED_CODE, reason: 'killed' } };
        }

        return notFound(execId);
      }
    },
    async write({ data, eof, execId, seq }) {
      await client.execs.stdin({
        execId: idOf(execId),
        seq: seq + 1,
        data,
        ...(eof ? { eof } : {}),
      });
    },
    resize: ({ execId, ...size }) => client.execs.resize({ execId: idOf(execId), ...size }),
    async kill({ execId }) {
      const id = idOf(execId);
      const session = (await client.execs.list()).find((listed) => listed.execId === id);

      if (session?.state === 'exited') return;

      killed.add(execId);

      try {
        await client.execs.delete({ execId: id });
      } catch (error) {
        if (!isSmolvmError(error, 404)) throw error;
      }
    },
    async list() {
      return (await client.execs.list()).map(({ execId, state, tty }) => ({
        execId: named.get(execId) ?? execId,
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
    exec: smolvmExec(client, cwd),
    files: smolvmFiles(client, cwd),
    ...(options.endpoint ? { endpoint: options.endpoint } : {}),
    close: () => Promise.resolve(),
  };
}

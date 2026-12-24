import { posix } from 'node:path';

import { frogbotError } from '../../errors/catalog.js';
import type { VMCommand, VMExec, VMExecChunk, VMExecExit, VMExecStartArgs } from '../types.js';
import { appendBytes, type FakeDisk, readBytes } from './files.js';
import { settle } from './settle.js';

/** What a fake command handler returns. `undefined` falls through to the built-in commands. */
export type FakeVMCommandResult = { stdout?: string; stderr?: string; code?: number };

/** Runs a command in the fake VM instead of the built-ins. Nothing ever runs on the host. */
export type FakeVMHandler = (args: {
  command: VMCommand;
  argv: string[];
  cwd: string;
  env: Record<string, string>;
  stdin: string;
  disk: FakeDisk;
}) => FakeVMCommandResult | Promise<FakeVMCommandResult | undefined> | undefined;

type Session = {
  chunks: VMExecChunk[];
  total: number;
  droppedBefore: number;
  exit?: VMExecExit;
  tty: boolean;
  seq: number;
  stdin: string;
  eof: boolean;
  waiters: Set<() => void>;
  timer?: NodeJS.Timeout;
};

const encoder = new TextEncoder();

/** Splits a shell string into words, keeping quoted words whole. */
export function words(command: string): string[] {
  const found = command.match(/'[^']*'|"[^"]*"|\S+/g) ?? [];

  return found.map((word) => word.replace(/^(['"])(.*)\1$/, '$2'));
}

function wake(session: Session): void {
  for (const waiter of session.waiters) waiter();

  session.waiters.clear();
}

function push(session: Session, stream: 'stderr' | 'stdout', text: string): void {
  if (!text || session.exit) return;

  const data = encoder.encode(text);

  session.chunks.push({ offset: session.total, stream, data });
  session.total += data.byteLength;
  wake(session);
}

function finish(session: Session, exit: VMExecExit): void {
  if (session.exit) return;

  clearTimeout(session.timer);
  session.exit = exit;
  wake(session);
}

/** Exec sessions for one fake machine. */
export function fakeExec({
  cwd,
  disk,
  env: machineEnv,
  handler,
  isRunning,
}: {
  cwd: string;
  disk: FakeDisk;
  /** The machine's own env, under each command's. */
  env: () => Record<string, string>;
  handler?: FakeVMHandler;
  isRunning: () => boolean;
}): VMExec & { sessions: Map<string, Session> } {
  const sessions = new Map<string, Session>();

  function sessionOf(execId: string): Session {
    const session = sessions.get(execId);

    if (!session) throw new Error(`[fakeVM] no exec session '${execId}'`);

    return session;
  }

  function waitForStdin(session: Session): Promise<void> {
    return session.eof || session.exit
      ? Promise.resolve()
      : new Promise((resolve) => session.waiters.add(() => resolve()));
  }

  async function builtIn(session: Session, args: VMExecStartArgs, argv: string[]): Promise<void> {
    const dir = posix.resolve(cwd, args.cwd ?? '.');
    const redirect = ['>', '>>'].includes(argv.at(-2) ?? '') ? argv.slice(-2) : undefined;
    const parts = redirect ? argv.slice(0, -2) : argv;
    const toStderr = parts.at(-1) === '>&2';
    const [name, ...rest] = toStderr ? parts.slice(0, -1) : parts;

    const write = (text: string) => {
      if (!redirect) return push(session, toStderr ? 'stderr' : 'stdout', text);

      appendBytes(
        disk,
        posix.resolve(dir, redirect[1] ?? '.'),
        encoder.encode(text),
        redirect[0] === '>',
      );
    };

    const env = { ...machineEnv(), ...args.env };

    while (args.stdin && !session.eof && !session.exit && name === 'cat' && !rest.length) {
      await waitForStdin(session);
    }

    const custom = await handler?.({
      command: args.command,
      argv,
      cwd: dir,
      env,
      stdin: session.stdin,
      disk,
    });

    if (custom) {
      push(session, 'stdout', custom.stdout ?? '');
      push(session, 'stderr', custom.stderr ?? '');

      return finish(session, { code: custom.code ?? 0 });
    }

    switch (name) {
      case 'echo':
        write(`${rest.join(' ')}\n`);

        return finish(session, { code: 0 });
      case 'pwd':
        write(`${dir}\n`);

        return finish(session, { code: 0 });
      case 'printenv':
        write(`${env[rest[0] ?? ''] ?? ''}\n`);

        return finish(session, { code: 0 });
      case 'true':
        return finish(session, { code: 0 });
      case 'false':
        return finish(session, { code: 1 });
      case 'exit':
        return finish(session, { code: Number(rest[0] ?? 0) });
      case 'cat':
        try {
          write(
            rest[0] === undefined
              ? session.stdin
              : new TextDecoder().decode(readBytes(disk, posix.resolve(dir, rest[0]))),
          );

          return finish(session, { code: 0 });
        } catch (error) {
          push(session, 'stderr', `cat: ${rest[0]}: ${String(error)}\n`);

          return finish(session, { code: 1 });
        }

      case 'sleep':
        setTimeout(() => finish(session, { code: 0 }), Number(rest[0] ?? 0) * 1_000).unref();

        return;
      default:
        push(session, 'stderr', `fake: command not found: ${name ?? ''}\n`);

        return finish(session, { code: 127 });
    }
  }

  return {
    sessions,
    start(args) {
      return settle(() => {
        if (sessions.has(args.execId)) return;

        if (!isRunning()) throw frogbotError('vm.not-running', 'The fake machine is not running.');

        const session: Session = {
          chunks: [],
          total: 0,
          droppedBefore: 0,
          tty: args.tty !== undefined,
          seq: 0,
          stdin: '',
          eof: !args.stdin,
          waiters: new Set(),
        };

        sessions.set(args.execId, session);

        if (args.timeoutMs !== undefined) {
          session.timer = setTimeout(
            () => finish(session, { code: 124, reason: 'timeout' }),
            args.timeoutMs,
          );

          session.timer.unref();
        }

        const argv = typeof args.command === 'string' ? words(args.command) : args.command;

        void builtIn(session, args, argv).catch((error: unknown) => {
          push(session, 'stderr', `${String(error)}\n`);
          finish(session, { code: 1, reason: 'error' });
        });
      });
    },
    async read({ after, execId, signal, waitMs = 0 }) {
      const session = sessionOf(execId);

      if (after >= session.total && !session.exit && waitMs > 0) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, waitMs);

          session.waiters.add(() => {
            clearTimeout(timer);
            resolve();
          });

          signal?.addEventListener('abort', () => resolve(), { once: true });
        });
      }

      signal?.throwIfAborted();

      const from = Math.max(after, session.droppedBefore);

      const chunks = session.chunks
        .filter(({ data, offset }) => offset + data.byteLength > from)
        .map((chunk) =>
          chunk.offset >= from
            ? chunk
            : { ...chunk, offset: from, data: chunk.data.slice(from - chunk.offset) },
        );

      return {
        chunks,
        next: Math.max(from, session.total),
        ...(after < session.droppedBefore
          ? { lost: { from: after, to: session.droppedBefore } }
          : {}),
        ...(session.exit ? { exit: session.exit } : {}),
      };
    },
    write({ data, eof, execId, seq }) {
      return settle(() => {
        const session = sessionOf(execId);

        if (seq < session.seq) return;

        if (seq > session.seq) {
          throw new Error(`[fakeVM] stdin write ${seq} arrived before ${session.seq}`);
        }

        session.seq += 1;
        session.stdin += new TextDecoder().decode(data);

        if (eof) session.eof = true;

        wake(session);
      });
    },
    resize({ execId }) {
      return settle(() => {
        if (!sessionOf(execId).tty) throw new Error('[fakeVM] the exec session has no terminal');
      });
    },
    kill({ execId }) {
      return settle(() => {
        finish(sessionOf(execId), { code: 137, reason: 'killed' });
      });
    },
    list() {
      return settle(() => {
        return [...sessions].map(([execId, session]) => ({
          execId,
          running: !session.exit,
          tty: session.tty,
        }));
      });
    },
  };
}

/** Drops a session's unread output, as a host does when nobody reads it in time. */
export function loseOutput(sessions: Map<string, Session>, execId: string): void {
  const session = sessions.get(execId);

  if (session) session.droppedBefore = session.total;
}

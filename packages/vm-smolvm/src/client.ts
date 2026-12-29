import type { Readable } from 'node:stream';

import { type SmolvmConnection, type SmolvmHttp, smolvmHttp } from './http.js';

/** One piece of an exec session's output, as smolvm sends it. `data` is base64. */
export type SmolvmExecChunk = { stream: 'stderr' | 'stdout'; offset: number; data: string };

/** smolvm's answer to starting or reading an exec session. */
export type SmolvmExecSession = {
  execId: string;
  state: 'exited' | 'running' | 'starting';
  /** The command ended and `output` reaches the end of its output. */
  done: boolean;
  exitCode?: number;
  /** Why it ended without an exit code, or what went wrong around it. */
  error?: string;
  output: SmolvmExecChunk[];
  next: number;
  lost?: { from: number; to: number };
  stdinApplied: number;
  tty: boolean;
  interactive: boolean;
};

export type SmolvmExecStart = {
  execId: string;
  /** Argv, or one string smolvm runs with `sh -lc`. */
  command: string | string[];
  cwd?: string;
  env?: Record<string, string>;
  timeoutSeconds?: number;
  /** Boots a stopped machine to run the command. smolvm's default is `true`. */
  autoStart?: boolean;
  interactive?: boolean;
  tty?: boolean;
  cols?: number;
  rows?: number;
};

export type SmolvmExecSummary = {
  execId: string;
  state: 'exited' | 'running' | 'starting';
  tty: boolean;
};

/** smolvm's answer to a one-request exec. */
export type SmolvmExecResult = { exitCode: number; stdout: string; stderr: string };

/** One machine's exec sessions and files on a smolvm server, or on a service that passes those routes through. */
export type SmolvmMachineClient = {
  url: string;
  machine: string;
  execs: {
    /** Starts a session. A start with an `execId` the server already has joins that session. */
    start: (args: SmolvmExecStart) => Promise<SmolvmExecSession>;
    /** Output after `after`, waiting up to `wait` seconds. `after` also tells the server it may drop what precedes it. */
    read: (args: {
      execId: string;
      after: number;
      wait?: number;
      signal?: AbortSignal;
    }) => Promise<SmolvmExecSession>;
    /** One stdin frame. smolvm numbers frames from 1. */
    stdin: (args: { execId: string; seq: number; data: Uint8Array; eof?: boolean }) => Promise<{
      stdinApplied: number;
    }>;
    resize: (args: { execId: string; cols: number; rows: number }) => Promise<void>;
    /** Kills the command if it runs, and forgets the session. */
    delete: (args: { execId: string }) => Promise<void>;
    list: () => Promise<SmolvmExecSummary[]>;
  };
  /** Runs a command in one request and answers its output. For short commands only. */
  run: (args: {
    autoStart?: boolean;
    command: string[];
    cwd?: string;
    signal?: AbortSignal;
  }) => Promise<SmolvmExecResult>;
  files: {
    /** A file's bytes, or a directory's `{ entries }` as JSON. */
    download: (args: {
      path: string;
      signal?: AbortSignal;
    }) => Promise<{ type: string; body: Readable }>;
    upload: (args: { path: string; body: Uint8Array; mode?: number }) => Promise<void>;
  };
};

function filePath(path: string): string {
  return path
    .replace(/^\/+/, '')
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

export function machineClient(http: SmolvmHttp, machine: string): SmolvmMachineClient {
  const at = `/machines/${encodeURIComponent(machine)}`;
  const exec = (execId: string) => `${at}/execs/${encodeURIComponent(execId)}`;

  return {
    url: http.url,
    machine,
    execs: {
      start: (args) => http.json({ method: 'POST', path: `${at}/execs`, json: args }),
      read: ({ after, execId, signal, wait }) =>
        http.json({
          method: 'GET',
          path: exec(execId),
          query: { after, wait },
          ...(signal ? { signal } : {}),
        }),
      stdin: ({ data, eof, execId, seq }) =>
        http.json({
          method: 'POST',
          path: `${exec(execId)}/stdin`,
          json: { seq, data: Buffer.from(data).toString('base64'), eof: eof ?? false },
        }),
      resize: async ({ cols, execId, rows }) => {
        await http.json({ method: 'POST', path: `${exec(execId)}/resize`, json: { cols, rows } });
      },
      delete: async ({ execId }) => {
        await http.json({ method: 'DELETE', path: exec(execId) });
      },
      list: async () =>
        (await http.json<{ execs: SmolvmExecSummary[] }>({ method: 'GET', path: `${at}/execs` }))
          .execs,
    },
    run: ({ autoStart, command, cwd, signal }) =>
      http.json({
        method: 'POST',
        path: `${at}/exec`,
        json: {
          command,
          ...(cwd ? { cwd } : {}),
          ...(autoStart === undefined ? {} : { autoStart }),
        },
        ...(signal ? { signal } : {}),
      }),
    files: {
      download: ({ path, signal }) =>
        http.stream({
          method: 'GET',
          path: `${at}/files/${filePath(path)}`,
          ...(signal ? { signal } : {}),
        }),
      upload: async ({ body, mode, path }) => {
        await http.json({
          method: 'PUT',
          path: `${at}/files/${filePath(path)}`,
          body,
          query: { mode: mode === undefined ? undefined : mode.toString(8).padStart(4, '0') },
        });
      },
    },
  };
}

/**
 * A client for one machine's exec sessions and files. Pass it to `smolvmDriver` to make the `VMDriver` an adapter's
 * `connect` returns, as an adapter for a placement service in front of smolvm does.
 */
export function createSmolvmMachineClient(
  args: SmolvmConnection & { machine: string },
): SmolvmMachineClient {
  const { machine, ...connection } = args;

  return machineClient(smolvmHttp(connection), machine);
}

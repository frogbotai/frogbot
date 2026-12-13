import { createHash } from 'node:crypto';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { createServer as createHttpsServer, type ServerOptions } from 'node:https';
import type { AddressInfo } from 'node:net';

import { isFrogBotError } from '../../../packages/frogbot/src/errors/FrogBotError.js';
import type {
  VMBinding,
  VMCredentials,
  VMFileStat,
} from '../../../packages/frogbot/src/exports/vm.js';
import type { TestVMSimulate } from '../../../packages/frogbot/src/exports/vm-testing.js';
import { fakeExec, loseOutput } from '../../../packages/frogbot/src/vm/fake/exec.js';
import {
  copyDisk,
  createDisk,
  type FakeDisk,
  fakeFiles,
} from '../../../packages/frogbot/src/vm/fake/files.js';
import { FILE_SCRIPTS } from '../../../packages/vm-smolvm/src/files.js';

const CWD = '/workspace';

type Exec = ReturnType<typeof fakeExec>;

type Session = { acked: number; fingerprint: string; interactive: boolean; tty: boolean };

type Machine = {
  name: string;
  labels: Record<string, string>;
  state: 'created' | 'paused' | 'running' | 'stopped';
  branchable: boolean;
  credentials: VMCredentials | null;
  ports: { host: number; guest: number }[];
  disk: FakeDisk;
  files: ReturnType<typeof fakeFiles>;
  exec: Exec;
  sessions: Map<string, Session>;
  spent: Set<string>;
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type FakeSmolvm = {
  url: string;
  simulate: Required<TestVMSimulate>;
  /** Every request, as `METHOD /path`. */
  requests: string[];
  close: () => Promise<void>;
};

function sendJSON(res: ServerResponse, status: number, body?: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

async function bodyOf(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];

  for await (const part of req) parts.push(part as Buffer);

  return Buffer.concat(parts);
}

function described(stat: VMFileStat): string {
  if (stat.type === 'directory') return 'directory';
  if (stat.type === 'symlink') return 'symbolic link';

  return stat.size ? 'regular file' : 'regular empty file';
}

function statLine(stat: VMFileStat): string {
  return `${described(stat)}|${stat.size}|${Math.floor(stat.mtimeMs / 1_000)}`;
}

/** A smolvm `serve` stand-in: the routes `@frogbotai/vm-smolvm` uses, with machines kept in memory. */
export async function startFakeSmolvm(
  options: { tls?: ServerOptions; token?: string } = {},
): Promise<FakeSmolvm> {
  const machines = new Map<string, Machine>();
  const requests: string[] = [];
  let dropNext = false;

  function make(name: string, labels: Record<string, string>, disk: FakeDisk): Machine {
    const machine: Machine = {
      name,
      labels,
      state: 'created',
      branchable: false,
      credentials: null,
      ports: [],
      disk,
      files: fakeFiles(disk, CWD),
      exec: fakeExec({ cwd: CWD, disk, isRunning: () => machine.state === 'running' }),
      sessions: new Map(),
      spent: new Set(),
    };

    machines.set(name, machine);

    return machine;
  }

  function machineOf(name: string): Machine {
    const machine = machines.get(name);

    if (!machine) throw new HttpError(404, 'NOT_FOUND', `machine '${name}' not found`);

    return machine;
  }

  const info = (machine: Machine) => ({
    name: machine.name,
    state: machine.state,
    labels: machine.labels,
    ports: machine.ports,
    branchable: machine.branchable,
  });

  function stopSessions(machine: Machine): void {
    for (const execId of machine.sessions.keys()) {
      void machine.exec.kill({ execId }).catch(() => undefined);
      machine.spent.add(execId);
    }

    machine.sessions.clear();
    machine.exec.sessions.clear();
  }

  async function readSession(machine: Machine, execId: string, after: number, wait: number) {
    const session = machine.sessions.get(execId);
    const inner = machine.exec.sessions.get(execId);

    if (!session || !inner) throw new HttpError(404, 'NOT_FOUND', `exec '${execId}' not found`);
    if (after > inner.total) throw new HttpError(400, 'BAD_REQUEST', 'offset beyond the end');

    session.acked = Math.max(session.acked, after);

    const floor = Math.max(session.acked, inner.droppedBefore);
    const from = Math.max(after, floor);
    const page = await machine.exec.read({ execId, after: from, waitMs: wait * 1_000 });
    const exit = inner.exit;
    const done = exit !== undefined && page.next === inner.total;

    return {
      execId,
      state: exit ? 'exited' : 'running',
      done,
      ...(done && exit && exit.reason !== 'error' ? { exitCode: exit.code } : {}),
      ...(done && exit?.reason === 'error' ? { error: 'the command failed' } : {}),
      output: page.chunks.map(({ data, offset, stream }) => ({
        stream,
        offset,
        data: Buffer.from(data).toString('base64'),
      })),
      next: page.next,
      ...(after < floor ? { lost: { from: after, to: floor } } : {}),
      stdinApplied: inner.seq,
      tty: session.tty,
      interactive: session.interactive,
    };
  }

  async function startSession(machine: Machine, body: Record<string, unknown>) {
    const execId = String(body.execId);
    const fingerprint = JSON.stringify([body.command, body.cwd, body.env, body.tty]);
    const existing = machine.sessions.get(execId);

    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        throw new HttpError(
          409,
          'CONFLICT',
          `execId '${execId}' already names a different command`,
        );
      }

      return { status: 200, body: await readSession(machine, execId, 0, 0) };
    }

    if (machine.spent.has(execId)) {
      throw new HttpError(
        409,
        'CONFLICT',
        `execId '${execId}' already ran on this machine and was collected`,
      );
    }

    if (machine.state !== 'running') machine.state = 'running';

    const interactive = Boolean(body.interactive) || Boolean(body.tty);

    machine.sessions.set(execId, { acked: 0, fingerprint, interactive, tty: Boolean(body.tty) });

    await machine.exec.start({
      execId,
      command: body.command as string | string[],
      ...(typeof body.cwd === 'string' ? { cwd: body.cwd } : {}),
      ...(body.env ? { env: body.env as Record<string, string> } : {}),
      ...(typeof body.timeoutSeconds === 'number'
        ? { timeoutMs: body.timeoutSeconds * 1_000 }
        : {}),
      ...(interactive ? { stdin: true } : {}),
      ...(body.tty
        ? { tty: { cols: Number(body.cols ?? 80), rows: Number(body.rows ?? 24) } }
        : {}),
    });

    return { status: 201, body: await readSession(machine, execId, 0, 0) };
  }

  async function fileScript(machine: Machine, argv: string[]) {
    const op = Object.entries(FILE_SCRIPTS).find(([, script]) => script === argv[2])?.[0];
    const [path = '', to = ''] = argv.slice(4);
    const ok = (stdout: string) => ({ exitCode: 0, stdout, stderr: '' });

    if (argv[0] !== 'sh' || argv[1] !== '-c' || !op) {
      throw new HttpError(400, 'BAD_REQUEST', 'the fake smolvm runs file scripts only on /exec');
    }

    try {
      switch (op) {
        case 'stat': {
          const stat = await machine.files.stat({ path });

          return stat ? ok(`${statLine(stat)}\0`) : { exitCode: 3, stdout: '', stderr: '' };
        }

        case 'list': {
          const entries = await machine.files.list({ path });

          return ok(entries.map((entry) => `${statLine(entry)}\0${entry.name}\0\0`).join(''));
        }

        case 'hash': {
          const stat = await machine.files.stat({ path });

          if (!stat) return { exitCode: 3, stdout: '', stderr: '' };
          if (stat.type === 'directory') return { exitCode: 5, stdout: '', stderr: '' };

          const data = await new Response((await machine.files.read({ path })).body).arrayBuffer();

          return ok(
            `${createHash('sha256').update(new Uint8Array(data)).digest('hex')}  ${path}\n`,
          );
        }

        case 'remove':
          await machine.files.remove({ path });

          return ok('');
        case 'move':
          await machine.files.move({ from: path, to });

          return ok('');
        default:
          await machine.files.mkdir({ path });

          return ok('');
      }
    } catch (error) {
      if (isFrogBotError(error, 'vm.not-found')) return { exitCode: 3, stdout: '', stderr: '' };
      if (isFrogBotError(error, 'vm.not-a-directory')) {
        return { exitCode: 4, stdout: '', stderr: '' };
      }

      if (isFrogBotError(error, 'vm.is-a-directory')) {
        return { exitCode: 5, stdout: '', stderr: '' };
      }

      throw error;
    }
  }

  async function files(
    machine: Machine,
    method: string,
    path: string,
    req: IncomingMessage,
    res: ServerResponse,
  ) {
    if (machine.state !== 'running') machine.state = 'running';

    try {
      if (method === 'PUT') {
        const mode = new URL(req.url ?? '/', 'http://x').searchParams.get('mode');
        const data = new Uint8Array(await bodyOf(req));

        await machine.files.write({
          path,
          body: data,
          ...(mode ? { mode: parseInt(mode, 8) } : {}),
        });

        return sendJSON(res, 200, { path, size: data.byteLength });
      }

      const stat = await machine.files.stat({ path });

      if (stat?.type === 'directory') {
        const entries = await machine.files.list({ path });

        return sendJSON(res, 200, {
          entries: entries.map(({ name, size, type }) => ({ name, kind: type, size })),
        });
      }

      const data = await new Response((await machine.files.read({ path })).body).arrayBuffer();

      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.end(Buffer.from(data));
    } catch (error) {
      if (isFrogBotError(error, 'vm.not-found')) {
        throw new HttpError(404, 'NOT_FOUND', `'${path}' not found`);
      }

      throw new HttpError(500, 'INTERNAL', String(error));
    }
  }

  async function machineRoute(
    machine: Machine,
    rest: string[],
    req: IncomingMessage,
    res: ServerResponse,
  ) {
    const method = req.method ?? 'GET';
    const [action, execId, sub] = rest;
    const query = new URL(req.url ?? '/', 'http://x').searchParams;
    const json = async () => {
      const raw = (await bodyOf(req)).toString('utf8');

      return (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
    };

    if (action === 'files') {
      return files(
        machine,
        method,
        `/${rest.slice(1).map(decodeURIComponent).join('/')}`,
        req,
        res,
      );
    }

    switch (`${method} ${action ?? ''}${sub ? ` ${sub}` : execId ? ' :exec' : ''}`) {
      case 'GET ':
        return sendJSON(res, 200, info(machine));
      case 'DELETE ':
        stopSessions(machine);
        machines.delete(machine.name);

        return sendJSON(res, 200, {});
      case 'POST start':
        machine.branchable = Boolean((await json()).branchable);
        machine.state = 'running';

        return sendJSON(res, 200, info(machine));
      case 'POST stop':
        stopSessions(machine);
        machine.state = 'stopped';

        return sendJSON(res, 200, info(machine));
      case 'POST pause':
        if (machine.state !== 'running') throw new HttpError(409, 'CONFLICT', 'not running');
        machine.state = 'paused';

        return sendJSON(res, 200, info(machine));
      case 'POST resume':
        if (machine.state !== 'paused') throw new HttpError(409, 'CONFLICT', 'not paused');
        machine.state = 'running';

        return sendJSON(res, 200, info(machine));
      case 'PUT credential-values':
        machine.credentials = (await json()).values as VMCredentials;

        return sendJSON(res, 204);
      case 'PUT ports': {
        const ports = (await json()).ports as Machine['ports'];
        const taken = [...machines.values()]
          .filter((other) => other !== machine)
          .flatMap((other) => other.ports);

        if (ports.some(({ host }) => taken.some((used) => used.host === host))) {
          throw new HttpError(409, 'PORT_IN_USE', 'a host port is already in use');
        }

        machine.ports = ports;

        return sendJSON(res, 200, info(machine));
      }

      case 'POST branches': {
        const body = await json();
        const name = String(body.name);

        if (machine.state !== 'running' || !machine.branchable) {
          throw new HttpError(409, 'CONFLICT', 'source is not branchable');
        }

        if (machines.has(name)) throw new HttpError(409, 'CONFLICT', 'child name already exists');

        const child = make(
          name,
          { ...machine.labels, ...(body.labels as Record<string, string>) },
          copyDisk(machine.disk),
        );

        child.state = 'running';

        return sendJSON(res, 200, info(child));
      }

      case 'POST exec':
        return sendJSON(res, 200, await fileScript(machine, (await json()).command as string[]));
      case 'POST execs': {
        const started = await startSession(machine, await json());

        return sendJSON(res, started.status, started.body);
      }

      case 'GET execs':
        return sendJSON(res, 200, {
          execs: [...machine.sessions].map(([id, session]) => ({
            execId: id,
            state: machine.exec.sessions.get(id)?.exit ? 'exited' : 'running',
            tty: session.tty,
          })),
        });
      case 'GET execs :exec':
        return sendJSON(
          res,
          200,
          await readSession(
            machine,
            execId,
            Number(query.get('after') ?? 0),
            Number(query.get('wait') ?? 0),
          ),
        );
      case 'DELETE execs :exec':
        if (!machine.sessions.has(execId)) {
          throw new HttpError(404, 'NOT_FOUND', `exec '${execId}' not found`);
        }

        await machine.exec.kill({ execId: execId });
        machine.sessions.delete(execId);
        machine.exec.sessions.delete(execId);
        machine.spent.add(execId);

        return sendJSON(res, 204);
      case 'POST execs stdin': {
        const session = machine.sessions.get(execId);
        const body = await json();

        if (!session) throw new HttpError(404, 'NOT_FOUND', `exec '${execId}' not found`);
        if (!session.interactive) throw new HttpError(409, 'CONFLICT', 'this exec takes no stdin');

        await machine.exec.write({
          execId: execId,
          seq: Number(body.seq) - 1,
          data: new Uint8Array(Buffer.from(String(body.data ?? ''), 'base64')),
          ...(body.eof ? { eof: true } : {}),
        });

        return sendJSON(res, 200, { stdinApplied: machine.exec.sessions.get(execId)?.seq ?? 0 });
      }

      case 'POST execs resize':
        if (!machine.sessions.get(execId)?.tty) {
          throw new HttpError(409, 'CONFLICT', 'this exec has no terminal');
        }

        return sendJSON(res, 204);
      default:
        throw new HttpError(404, 'NOT_FOUND', `no route ${method} ${req.url}`);
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    requests.push(`${req.method} ${req.url}`);

    if (options.token && req.headers.authorization !== `Bearer ${options.token}`) {
      throw new HttpError(401, 'UNAUTHORIZED', 'missing token');
    }

    const path = new URL(req.url ?? '/', 'http://x').pathname;
    const [, api, version, collection, name, ...rest] = path.split('/');

    if (api !== 'api' || version !== 'v1' || collection !== 'machines') {
      throw new HttpError(404, 'NOT_FOUND', `no route ${path}`);
    }

    if (!name) {
      if (req.method === 'GET') {
        return sendJSON(res, 200, { machines: [...machines.values()].map(info) });
      }

      const body = JSON.parse((await bodyOf(req)).toString('utf8')) as {
        name: string;
        labels?: Record<string, string>;
      };

      if (machines.has(body.name)) throw new HttpError(409, 'CONFLICT', 'machine already exists');

      const machine = make(body.name, body.labels ?? {}, createDisk(CWD));

      if (dropNext) {
        dropNext = false;

        return void res.destroy();
      }

      return sendJSON(res, 200, info(machine));
    }

    return machineRoute(machineOf(decodeURIComponent(name)), rest, req, res);
  }

  const listener = (req: IncomingMessage, res: ServerResponse) => {
    handle(req, res).catch((error: unknown) => {
      const { code, message, status } =
        error instanceof HttpError
          ? error
          : { status: 500, code: 'INTERNAL', message: String(error) };

      if (!res.headersSent) sendJSON(res, status, { error: message, code });
    });
  };

  const server: Server = options.tls
    ? createHttpsServer(options.tls, listener)
    : createHttpServer(listener);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const { port } = server.address() as AddressInfo;
  const byBinding = (binding: VMBinding) => machineOf(String(binding.machine));

  return {
    url: `${options.tls ? 'https' : 'http'}://127.0.0.1:${port}`,
    requests,
    simulate: {
      dropCreateAnswer: () => {
        dropNext = true;
      },
      restartHost: () => {
        for (const machine of machines.values()) {
          stopSessions(machine);
          machine.credentials = null;
          if (machine.state === 'running') machine.state = 'stopped';
        }
      },
      credentials: (binding) => byBinding(binding).credentials,
      loseOutput: ({ binding, execId }) => loseOutput(byBinding(binding).exec.sessions, execId),
      machines: () => machines.size,
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

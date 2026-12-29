import { type ChildProcess, execFile, execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterAll, beforeAll, expect } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '..', '..', '..');
const bin = join(repoRoot, 'packages', 'frogbot', 'bin.js');
const fixture = join(repoRoot, 'test', 'e2e', 'fixtures', 'service-app');
const apps = join(fixture, '.apps');

export type Registration = {
  id: string;
  dir: string;
  url: string;
  port: number;
  pid: number;
  serverPid?: number;
  state: string;
  lastError?: string;
};

let state: string;
const running = new Set<ChildProcess>();

/** The folder `frogbot up` keeps its registrations in for this file's apps. */
export const stateDir = () => state;

function env(): NodeJS.ProcessEnv {
  const vars: NodeJS.ProcessEnv = { ...process.env, XDG_STATE_HOME: state };

  for (const key of ['NODE_ENV', 'NODE_PATH', 'NODE_OPTIONS', 'FROGBOT_DIST_DIR']) delete vars[key];

  for (const key of Object.keys(vars)) if (key.startsWith('VITEST')) delete vars[key];

  return vars;
}

export function frogbot(cwd: string, ...args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((done) => {
    const child = execFile(
      process.execPath,
      [bin, ...args],
      { cwd, env: env(), timeout: 300_000 },
      (error, stdout, stderr) => {
        running.delete(child);

        done({
          code: error ? Number((error as { code?: number }).code ?? 1) : 0,
          output: `${stdout}${stderr}`,
        });
      },
    );

    running.add(child);
  });
}

export function registrations(): Registration[] {
  const dir = join(state, 'frogbot', 'services');

  if (!existsSync(dir)) return [];

  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as Registration);
}

export const registrationOf = (dir: string) => registrations().find((found) => found.dir === dir);

export function alive(pid: number | undefined): boolean {
  if (!pid) return false;

  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
}

export async function get(url: string): Promise<{ status: number; text: string }> {
  const response = await fetch(url);

  return { status: response.status, text: await response.text() };
}

export const write = (dir: string, file: string, text: string) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
};

export const catchAll = 'src/app/(frogbot)/api/[...slug]/route.ts';

export function serversIn(dir: string): number[] {
  const pids = execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' })
    .split('\n')
    .filter((line) => line.includes('next-server'))
    .map((line) => Number.parseInt(line, 10));

  return pids.filter((pid) => cwdOf(pid) === dir);
}

function cwdOf(pid: number): string | undefined {
  try {
    return readlinkSync(`/proc/${pid}/cwd`);
  } catch {}

  try {
    const lines = execFileSync('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], {
      encoding: 'utf8',
    }).split('\n');

    return lines.find((line) => line.startsWith('n'))?.slice(1);
  } catch {
    return undefined;
  }
}

export function canBindIpv6(): Promise<boolean> {
  return new Promise((done) => {
    const server = createServer();

    server.once('error', () => done(false));
    server.listen(0, '::1', () => server.close(() => done(true)));
  });
}

export function unusedPort(): Promise<number> {
  return new Promise((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };

      server.close(() => done(port));
    });
  });
}

export const serviceLog = (dir: string) =>
  readFileSync(join(dir, '.frogbot', 'service.log'), 'utf8');
export const setText = (dir: string, value: string) =>
  write(dir, 'src/text.ts', `export const text: string = ${value};\n`);

function copyApp(to: string) {
  for (const name of readdirSync(fixture)) {
    if (/^(node_modules|\.apps|\.frogbot)$|\.db(-.*)?$/.test(name)) continue;

    cpSync(join(fixture, name), join(to, name), {
      recursive: true,
      filter: (source) => !source.endsWith('importMap.js'),
    });
  }
}

export function columns(db: string) {
  const read = new DatabaseSync(db, { readOnly: true });

  try {
    return read.prepare('PRAGMA table_info(notes)').all() as { name: string; notnull: number }[];
  } finally {
    read.close();
  }
}

const START_TIMEOUT = 600_000;

export const BUILD = { timeout: 240_000, interval: 250 };
export const ipv6 = await canBindIpv6();

/**
 * Copies the service fixture into `.apps/<label>-<name>` for each name, with a state folder of
 * its own, runs `frogbot up` in each on a free port unless `up` is false, and stops them and
 * removes the copies after the file.
 */
export function useApps<const Name extends string>(
  label: string,
  names: Name[],
  { up = true }: { up?: boolean } = {},
) {
  const dirs = Object.fromEntries(
    names.map((name) => [name, join(apps, `${label}-${name}`)]),
  ) as Record<Name, string>;

  beforeAll(async () => {
    state = mkdtempSync(join(tmpdir(), `frogbot-service-${label}-`));

    for (const dir of Object.values<string>(dirs)) {
      rmSync(dir, { recursive: true, force: true });
      copyApp(dir);
    }

    if (!up) return;

    for (const dir of Object.values<string>(dirs)) {
      const started = await frogbot(dir, 'up', '--port', String(await unusedPort()));

      expect(started.code, started.output).toBe(0);
    }
  }, START_TIMEOUT);

  afterAll(() => {
    for (const child of running) child.kill('SIGKILL');

    for (const found of registrations()) {
      for (const pid of [found.pid, found.serverPid]) {
        if (!pid) continue;
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {}

        try {
          process.kill(pid, 'SIGKILL');
        } catch {}
      }
    }

    for (const dir of Object.values<string>(dirs)) rmSync(dir, { recursive: true, force: true });

    rmSync(state, { recursive: true, force: true });
  });

  return dirs;
}

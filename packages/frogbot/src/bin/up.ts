import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';

import nextEnvImport from '@next/env';

import type { SyncSchema } from '../database/types.js';
import { commandUsage } from './help.js';
import { CliError, usageError } from './json.js';
import { findNextConfig } from './runNext.js';
import {
  installLaunchAgent,
  launchAgentBin,
  launchAgentFile,
  uninstallLaunchAgent,
} from './service/launchAgent.js';
import { appDir, appPaths, registrationFile, serviceId } from './service/paths.js';
import {
  choosePort,
  HOST,
  parsePort,
  parsePortNumber,
  readSavedPort,
  writeSavedPort,
} from './service/ports.js';
import {
  isAlive,
  listRegistrations,
  readRegistration,
  type Registration,
  type ServiceMode,
} from './service/registration.js';
import { frogbotBin } from './service/runtime.js';
import { stopLeftServer } from './service/stop.js';
import { BOOT_FAILED, SETTINGS_SIGNAL, supervise } from './service/supervisor.js';

const STDERR_LIMIT = 8 * 1024;
const POLL_MS = 200;
const LAUNCHD_REGISTER_MS = 30_000;
const MOVE_MS = 10_000;
const SWITCH_MS = 5 * 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function shellEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...(nextEnvImport.initialEnv ?? process.env),
  } as NodeJS.ProcessEnv;

  for (const key of Object.keys(env)) if (key.startsWith('FROGBOT_SERVICE')) delete env[key];

  return env;
}

/** How long ago `since` was, rounded down: `45 s`, `2 min`, `3 h`, `2 d`. */
export function age(since: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - since) / 1000));

  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h`;

  return `${Math.floor(seconds / 86_400)} d`;
}

/** Whether an app that is up has no server answering: no build has worked, or its server crashed or failed to start. */
export function nothingServes(found: Registration): boolean {
  return (
    found.state === 'build failed' ||
    found.state === 'crashed' ||
    (found.state === 'update failed' && !found.serverPid)
  );
}

/** What `up` prints for an app already up: that it is watching, its last build, and its last error. */
export function alreadyUp(found: Registration, now = Date.now()): string[] {
  const built = Date.parse(found.builtAt ?? '');
  const last =
    Number.isNaN(built) || found.mode === 'dev' ? '' : ` (last build ${age(built, now)} ago)`;

  const watching = found.mode === 'dev' ? 'in dev mode, hot reloading' : 'watching for changes';
  const serving =
    found.state === 'build failed'
      ? `${found.dir} is already up at ${found.url}, but its build failed; it rebuilds on your next change`
      : nothingServes(found)
        ? `${found.dir} is already up at ${found.url}, but nothing is serving (${found.state}); it rebuilds on your next change`
        : `${found.dir} is already up at ${found.url}, ${watching}${last}`;

  return [
    `[frogbot] ${serving}`,
    ...(found.lastError ? [`[frogbot] last error: ${found.lastError}`] : []),
  ];
}

/** What `frogbot up --json` adds to its result. */
export type UpResult = {
  folder: string;
  url: string;
  mode: ServiceMode;
  state: string;
  log: string;
};

const upResult = (registration: Registration): UpResult => ({
  folder: registration.dir,
  url: registration.url,
  mode: registration.mode,
  state: registration.state,
  log: registration.log,
});

function reportUp(registration: Registration, log: (line: string) => void): UpResult {
  const mode = registration.mode === 'dev' ? ' in dev mode, hot reloading' : '';

  log(`[frogbot] ${registration.dir} is up at ${registration.url}${mode}`);
  log(`[frogbot] log: ${registration.log}`);

  return upResult(registration);
}

export type UpOptions = { port?: number | 'auto'; autostart: boolean; dev: boolean };

export function parseUpArgs(args: string[]): UpOptions {
  const options: UpOptions = { autostart: false, dev: false };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--autostart') options.autostart = true;
    else if (arg === '--dev') options.dev = true;
    else if (arg === '--port' || arg === '-p') options.port = parsePort(args[++i]);
    else if (arg.startsWith('--port=')) options.port = parsePort(arg.slice('--port='.length));
    else {
      throw usageError(`${commandUsage('up')}; "${arg}" isn't one of them`);
    }
  }

  if (options.dev && options.autostart) {
    throw usageError(
      "[frogbot] --dev can't start at login; --autostart is for hosting. Run `frogbot up --dev` after each login",
    );
  }

  return options;
}

const otherPorts = (id: string) =>
  new Set(
    listRegistrations()
      .filter((registration) => registration.id !== id && isAlive(registration.pid))
      .map((registration) => registration.port),
  );

async function pickPort(
  dir: string,
  id: string,
  requested?: number | 'auto',
): Promise<{ port: number; chosen: boolean }> {
  const saved = readSavedPort(appPaths(dir).port);
  const taken = otherPorts(id);

  if (typeof requested === 'number') {
    return { port: await choosePort({ requested, taken }), chosen: true };
  }

  const fallback = saved && requested === 'auto' ? { ...saved, chosen: false } : saved;
  const port = await choosePort({ saved: fallback, taken });

  return { port, chosen: Boolean(fallback?.chosen) };
}

function readTail(file: string, from = 0): string {
  try {
    const text = readFileSync(file, 'utf8');

    return text.slice(Math.max(from, text.length - STDERR_LIMIT)).trim();
  } catch {
    return '';
  }
}

const sizeOf = (file: string) => (existsSync(file) ? statSync(file).size : 0);

async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });

    await response.body?.cancel();

    return response.status < 500;
  } catch {
    return false;
  }
}

async function superviseHere(): Promise<void> {
  const dir = appDir(process.cwd());
  const id = serviceId(dir);
  const found = readRegistration(registrationFile(id));

  if (found && found.pid !== process.pid && isAlive(found.pid)) {
    process.stderr.write(`${alreadyUp(found).join('\n')}\n`);

    return;
  }

  process.stderr.on('error', () => {});

  await stopLeftServer(found?.serverPid, dir);

  const port = parsePortNumber(process.env.FROGBOT_SERVICE_PORT) ?? (await pickPort(dir, id)).port;

  await supervise({
    dir,
    port,
    autostart: process.env.FROGBOT_SERVICE_AUTOSTART === '1',
    mode: process.env.FROGBOT_SERVICE_MODE === 'dev' ? 'dev' : 'production',
    env: shellEnv(),
    onBoot: (error) => {
      if (error) process.stderr.write(`${BOOT_FAILED} ${error.message}\n`);
    },
  });
}

async function schemaStep(): Promise<void> {
  const { loadConfig } = await import('../config/load.js');
  const config = await loadConfig({ cwd: process.cwd(), mode: 'runtime' });
  const { syncSchema } = (await config._internal.payloadConfig).db as {
    syncSchema?: SyncSchema;
  };

  const result = syncSchema
    ? await syncSchema({ config })
    : { ok: true as const, applied: [], kept: [] };

  process.stdout.write(
    `\n${JSON.stringify({
      frogbot: 'schema',
      ok: result.ok,
      applied: result.applied.length,
      kept: result.kept,
      ...(!result.ok && { error: result.error }),
    })}\n`,
  );

  process.exit(result.ok ? 0 : 1);
}

type Deps = {
  log?: (line: string) => void;
  spawnSupervisor?: (dir: string, env: NodeJS.ProcessEnv) => ChildProcess;
  install?: typeof installLaunchAgent;
  uninstall?: typeof uninstallLaunchAgent;
  platform?: NodeJS.Platform;
};

const defaultSpawn = (dir: string, env: NodeJS.ProcessEnv) =>
  spawn(process.execPath, [frogbotBin, 'up'], {
    cwd: dir,
    env,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
  });

type Start = {
  failed: () => string | undefined;
  release: () => void;
  undo: () => Promise<void>;
};

function startDetached(child: ChildProcess): Start {
  let stderr = '';
  let exit: string | undefined;

  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = (stderr + String(chunk)).slice(-STDERR_LIMIT);
  });

  child.once('exit', (code, signal) => {
    exit = signal ?? `exit ${code}`;
  });

  child.once('error', (error) => {
    exit = error.message;
  });

  const release = () => {
    child.stderr?.destroy();
    child.unref();
  };

  return {
    failed: () => {
      if (stderr.includes(BOOT_FAILED)) return stderr.trim();

      return exit === undefined ? undefined : stderr.trim() || `the supervisor stopped (${exit})`;
    },
    release,
    undo: () => Promise.resolve(release()),
  };
}

async function startAtLogin({
  id,
  dir,
  file,
  env,
  install,
  uninstall,
}: {
  id: string;
  dir: string;
  file: string;
  env: NodeJS.ProcessEnv;
  install: typeof installLaunchAgent;
  uninstall: typeof uninstallLaunchAgent;
}): Promise<Start> {
  const { launchdLog } = appPaths(dir);
  const from = sizeOf(launchdLog);
  const keep = (key: string) =>
    (key.startsWith('FROGBOT_') && key !== 'FROGBOT_SERVICE_PORT') ||
    ['PATH', 'XDG_STATE_HOME', 'NODE_OPTIONS'].includes(key);

  const variables = Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && keep(entry[0]),
    ),
  );

  const started = Date.now();

  await install({
    id,
    dir,
    node: process.execPath,
    bin: launchAgentBin(dir, frogbotBin),
    log: launchdLog,
    env: variables,
  });

  return {
    failed: () => {
      const text = readTail(launchdLog, from);

      if (text.includes(BOOT_FAILED)) return text;
      if (!readRegistration(file) && Date.now() - started > LAUNCHD_REGISTER_MS) {
        return text || 'launchd did not start the supervisor';
      }

      return undefined;
    },
    release: () => {},
    undo: async () => {
      await uninstall(id);
    },
  };
}

/**
 * `frogbot up [--port <n>] [--dev] [--autostart]`: starts the app's supervisor in the background, waits until
 * the app answers, and prints its URL and log. A first build or start that fails prints the error's
 * tail and exits 1; the supervisor keeps watching and rebuilds on the next change (571 D3).
 */
export async function up(args: string[] = [], deps: Deps = {}): Promise<UpResult | void> {
  if (process.env.FROGBOT_SERVICE === 'schema') return schemaStep();
  if (process.env.FROGBOT_SERVICE === 'supervise') return superviseHere();

  const {
    log = console.log,
    spawnSupervisor = defaultSpawn,
    install = installLaunchAgent,
    uninstall = uninstallLaunchAgent,
    platform = process.platform,
  } = deps;

  const options = parseUpArgs(args);

  if (options.autostart && platform !== 'darwin') {
    throw new Error(
      '[frogbot] --autostart needs macOS (a LaunchAgent); elsewhere run `frogbot up` after each login',
    );
  }

  const dir = appDir(process.cwd());

  if (!findNextConfig(dir)) {
    throw new Error(
      `[frogbot] no next.config.{ts,mjs,js,cjs} in ${dir}; run \`frogbot up\` in your app's folder`,
    );
  }

  const id = serviceId(dir);
  const file = registrationFile(id);
  const found = readRegistration(file);
  const paths = appPaths(dir);

  if (found && isAlive(found.pid)) {
    if (options.autostart && !found.autostart) {
      throw new Error(
        `[frogbot] ${dir} is already up at ${found.url}, without autostart; run \`frogbot down\`, then \`frogbot up --autostart\``,
      );
    }

    return keepRunning(found, options, log);
  }

  const { port, chosen } = await pickPort(dir, id, options.port);

  writeSavedPort(paths.port, { port, chosen });

  const env: NodeJS.ProcessEnv = {
    ...shellEnv(),
    FROGBOT_SERVICE: 'supervise',
    FROGBOT_SERVICE_PORT: String(port),
    ...(options.autostart && { FROGBOT_SERVICE_AUTOSTART: '1' }),
    ...(options.dev && { FROGBOT_SERVICE_MODE: 'dev' }),
  };

  const start = options.autostart
    ? await startAtLogin({ id, dir, file, env, install, uninstall })
    : startDetached(spawnSupervisor(dir, env));

  try {
    await waitUntilUp(file, start.failed);
  } catch (error) {
    const left = stillUp(file);

    if (left) start.release();
    else await start.undo();

    throw upFailed(error, paths.log, left);
  }

  start.release();

  const result = reportUp(readRegistration(file)!, log);

  if (options.autostart) log(`[frogbot] starts at login: ${launchAgentFile(id)}`);

  return result;
}

async function keepRunning(
  found: Registration,
  { port: requested, dev }: UpOptions,
  log: (line: string) => void,
): Promise<UpResult> {
  const paths = appPaths(found.dir);
  const mode: ServiceMode = dev ? 'dev' : 'production';
  const switching = mode !== (found.switching ?? found.mode);

  if (requested === 'auto' || requested === found.port) {
    writeSavedPort(paths.port, { port: found.port, chosen: requested !== 'auto' });
  }

  const moving = typeof requested === 'number' && requested !== found.port;

  if (!switching && !moving) {
    if (found.state === 'starting') return awaitFirstBuild(found, log);

    if (nothingServes(found)) {
      throw new CliError(`${alreadyUp(found).join('\n')}\n[frogbot] log: ${found.log}`, {
        code: 'BUILD_FAILED',
      });
    }

    for (const line of alreadyUp(found)) log(line);

    return upResult(found);
  }

  if (moving) {
    await choosePort({ requested, taken: otherPorts(found.id) });
    writeSavedPort(paths.port, { port: requested, chosen: true });
  }

  if (switching) writeFileSync(paths.modeRequest, `${mode}\n`);

  process.kill(found.pid, SETTINGS_SIGNAL);

  if (switching) {
    log(`[frogbot] switching ${found.dir} to ${mode} mode`);

    await waitFor(found, () => !existsSync(paths.modeRequest), MOVE_MS).catch(() => {
      rmSync(paths.modeRequest, { force: true });
      throw new Error(
        `[frogbot] ${found.dir}'s supervisor didn't take the switch; run \`frogbot down\`, then \`frogbot up${dev ? ' --dev' : ''}\``,
      );
    });

    const done = await waitFor(found, (now) => !now.switching, SWITCH_MS);

    if (done.mode !== mode) {
      throw new Error(
        `[frogbot] couldn't switch ${found.dir} to ${mode} mode${done.lastError ? `: ${done.lastError}` : ''}; see ${found.log}`,
      );
    }

    log(`[frogbot] ${found.dir} is up at ${done.url} in ${mode} mode`);
  }

  if (moving) {
    await waitFor(
      found,
      (now) => now.port === requested,
      MOVE_MS,
      `move ${found.dir} to port ${requested}`,
    );

    log(`[frogbot] moved ${found.dir} to http://${HOST}:${requested}`);
  }

  return upResult(readRegistration(registrationFile(found.id)) ?? found);
}

async function awaitFirstBuild(
  found: Registration,
  log: (line: string) => void,
): Promise<UpResult> {
  const file = registrationFile(found.id);

  log(`[frogbot] ${found.dir} is already starting; waiting for its first build`);

  try {
    await waitUntilUp(file, () => {
      const now = readRegistration(file);

      if (!now || !isAlive(now.pid)) return 'the supervisor stopped';
      if (nothingServes(now)) return now.lastError ?? now.state;

      return undefined;
    });
  } catch (error) {
    throw upFailed(error, found.log, stillUp(file));
  }

  return reportUp(readRegistration(file) ?? found, log);
}

async function waitFor(
  found: Registration,
  ready: (now: Registration) => boolean,
  ms: number,
  what = `switch ${found.dir}`,
): Promise<Registration> {
  const file = registrationFile(found.id);
  const deadline = Date.now() + ms;

  for (;;) {
    const now = readRegistration(file);

    if (now && ready(now)) return now;

    if (Date.now() > deadline || !now || !isAlive(now.pid)) {
      throw new Error(
        `[frogbot] couldn't ${what}${now?.lastError ? `: ${now.lastError}` : ''}; see ${found.log}`,
      );
    }

    await sleep(POLL_MS);
  }
}

async function waitUntilUp(file: string, failed: () => string | undefined): Promise<void> {
  for (;;) {
    const reason = failed();

    if (reason !== undefined) throw new Error(reason);

    const registration = readRegistration(file);

    if (registration?.state === 'running' && (await answers(registration.url))) return;

    await sleep(POLL_MS);
  }
}

function stillUp(file: string): Registration | undefined {
  const found = readRegistration(file);

  return found && isAlive(found.pid) ? found : undefined;
}

function upFailed(error: unknown, logFile: string, left?: Registration): CliError {
  const message = (error instanceof Error ? error.message : String(error))
    .replaceAll(BOOT_FAILED, '')
    .trim();

  const tail = readTail(logFile).split('\n').slice(-20).join('\n');
  const lastLines = tail && !message.includes(tail) ? `\n\nLast lines of ${logFile}:\n${tail}` : '';
  const watching = left
    ? `\n\n[frogbot] still watching ${left.dir} at ${left.url}; it rebuilds on your next change (\`frogbot down\` to stop)`
    : '';

  return new CliError(`[frogbot] up failed:\n${message}${lastLines}${watching}`, {
    code: left ? 'BUILD_FAILED' : undefined,
  });
}

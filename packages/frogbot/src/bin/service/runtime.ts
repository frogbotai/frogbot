import { type ChildProcess, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { resolveNextBin } from '../runNext.js';
import type { Log } from './log.js';
import { appPaths, type Slot } from './paths.js';
import { HOST } from './ports.js';

/** The app a runtime builds and serves, and where its output goes. */
export type App = {
  dir: string;
  /** The environment children start from: the shell's, without the supervisor's loaded `.env`. */
  env: NodeJS.ProcessEnv;
  log: Log;
};

/**
 * The only framework-specific part of `frogbot up`: the supervisor, proxy, watcher and registration
 * call only this, so another framework's runtime plugs in beside `nextRuntime`.
 */
export type AppRuntime = {
  /**
   * Writes what the build reads (the import map) and the app's types, returning the types file's
   * absolute path when it is known so the watcher can skip that write.
   */
  prepare: (app: App) => Promise<{ typesFile?: string }>;
  /** Builds into `slot`, never the one being served. */
  build: (app: App, slot: Slot) => Promise<void>;
  /** Starts a production server on `slot`'s build at `127.0.0.1:<port>`, leading its own process group. */
  start: (app: App, slot: Slot, port: number) => ChildProcess;
};

export class StepError extends Error {
  constructor(
    message: string,
    readonly output: string,
  ) {
    super(message);
  }
}

/** FrogBot's own `bin.js`, run with this Node. */
export const frogbotBin = fileURLToPath(new URL('../../../bin.js', import.meta.url));

const TAIL_BYTES = 32 * 1024;

const lifeline = pathToFileURL(fileURLToPath(new URL('./lifeline.js', import.meta.url))).href;

function withLifeline(env: NodeJS.ProcessEnv): {
  env: NodeJS.ProcessEnv;
  stdio: ['ignore', 'pipe', 'pipe', 'pipe'];
} {
  return {
    env: {
      ...env,
      FROGBOT_LIFELINE_FD: '3',
      NODE_OPTIONS: [env.NODE_OPTIONS, `--import=${lifeline}`].filter(Boolean).join(' '),
    },
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
  };
}

/** Keeps the last `TAIL_BYTES` of a child's output. */
export function outputTail(child: ChildProcess): () => string {
  let output = '';
  const keep = (chunk: Buffer) => {
    output = (output + String(chunk)).slice(-TAIL_BYTES);
  };

  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);

  return () => output;
}

function pipeToLog(child: ChildProcess, toLog: (chunk: Buffer) => void) {
  child.stdout?.on('data', toLog);
  child.stderr?.on('data', toLog);
}

/**
 * Runs a child to its end, its output in the log under `tag` unless `quiet`; a failure carries the
 * output's tail.
 */
export function runStep(
  app: App,
  name: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  { quiet = false, tag = name } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: app.dir, ...withLifeline(env) });
    const tail = outputTail(child);

    if (!quiet) pipeToLog(child, app.log.stream(tag));

    child.on('error', (error) =>
      reject(new StepError(`${name} could not start: ${error.message}`, tail())),
    );

    child.on('close', (code, signal) => {
      if (code === 0) resolve(tail());
      else reject(new StepError(`${name} failed (${signal ?? `exit ${code}`})`, tail()));
    });
  });
}

/**
 * Starts `next <command>` on `127.0.0.1:<port>`, leading its own process group, its output in the
 * log under `tag`.
 */
export function startNext({
  app,
  command,
  port,
  env,
  tag,
}: {
  app: App;
  command: 'dev' | 'start';
  port: number;
  env: NodeJS.ProcessEnv;
  tag: string;
}): ChildProcess {
  const child = spawn(
    process.execPath,
    [resolveNextBin(app.dir), command, '-p', String(port), '-H', HOST],
    { cwd: app.dir, detached: true, ...withLifeline(env) },
  );

  pipeToLog(child, app.log.stream(tag));

  return child;
}

const TYPES_LINE = /^\[frogbot\] types (?:written to|unchanged at) (.+)$/;

/** The types file named by the last types line `generate:types` printed, if it printed one. */
export function parseTypesFile(output: string): string | undefined {
  return output
    .split('\n')
    .map((line) => TYPES_LINE.exec(line.trimEnd())?.[1])
    .filter((file) => file !== undefined)
    .at(-1);
}

/**
 * The env keys Next's bundled `@vercel/detect-agent` reads to tell a coding agent's command, and
 * the policy an agent's `next upgrade` sets. A build under `up` is the service's, not the agent's
 * that started it, so Next's advisory check warns instead of refusing to build (571 D2).
 */
export const AGENT_ENV_KEYS = [
  'AI_AGENT',
  'ANTIGRAVITY_AGENT',
  'AUGMENT_AGENT',
  'CLAUDECODE',
  'CLAUDE_CODE',
  'CLAUDE_CODE_IS_COWORK',
  'CODEX_CI',
  'CODEX_SANDBOX',
  'CODEX_THREAD_ID',
  'COPILOT_ALLOW_ALL',
  'COPILOT_GITHUB_TOKEN',
  'COPILOT_MODEL',
  'CURSOR_AGENT',
  'CURSOR_EXTENSION_HOST_ROLE',
  'CURSOR_TRACE_ID',
  'GEMINI_CLI',
  'OPENCODE_CLIENT',
  'REPL_ID',
  '__NEXT_AGENT_UPGRADE',
];

/** `env` without the coding-agent markers in {@link AGENT_ENV_KEYS}. */
export function serviceBuildEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept = { ...env };

  for (const key of AGENT_ENV_KEYS) delete kept[key];

  return kept;
}

const productionEnv = (app: App, slot: Slot): NodeJS.ProcessEnv => ({
  ...app.env,
  NODE_ENV: 'production',
  FROGBOT_DIST_DIR: appPaths(app.dir).distDir(slot),
  FROGBOT_SERVICE: undefined,
  FROGBOT_SUPERVISED: '1',
});

export const nextRuntime: AppRuntime = {
  async prepare(app) {
    const env = { ...app.env, FROGBOT_SERVICE: undefined };

    await runStep(app, 'importmap', [frogbotBin, 'generate:importmap'], env);

    try {
      return {
        typesFile: parseTypesFile(await runStep(app, 'types', [frogbotBin, 'generate:types'], env)),
      };
    } catch (error) {
      app.log.write('types', `${(error as Error).message}; the build goes on with the old types`);

      return {};
    }
  },

  async build(app, slot) {
    await runStep(
      app,
      'build',
      [resolveNextBin(app.dir), 'build'],
      serviceBuildEnv({
        ...productionEnv(app, slot),
        NODE_OPTIONS: app.env.NODE_OPTIONS ?? '--no-deprecation --max-old-space-size=8000',
      }),
      { tag: 'build:next' },
    );
  },

  start: (app, slot, port) =>
    startNext({
      app,
      command: 'start',
      port,
      env: productionEnv(app, slot),
      tag: `server ${slot}`,
    }),
};

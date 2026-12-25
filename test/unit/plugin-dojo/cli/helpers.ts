import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { onTestFinished } from 'vitest';

import type {
  DeployConfig,
  DeployEnv,
  DeployIO,
} from '../../../../packages/frogbot/src/bin/deploy/types.js';

const execFileAsync = promisify(execFile);

const modifiedAt = new Date('2026-01-01T00:00:00Z');

const gitEnv: NodeJS.ProcessEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
  NODE_ENV: process.env.NODE_ENV,
};

export async function tempDir(): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'frogbot-share-test-')));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));

  return dir;
}

export async function writeFiles(root: string, files: Record<string, string>): Promise<void> {
  for (const [path, contents] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), contents);
  }
}

export async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, env: gitEnv },
  );

  return stdout;
}

export async function gitRepo(root: string): Promise<void> {
  await git(root, 'init', '-q');
}

export type TestIO = {
  io: DeployIO;
  stdout: () => string[];
  stderr: () => string[];
  opened: string[];
  asked: string[];
  /** The options of each multiselect, as shown. */
  choices: { value: string; label: string }[][];
};

const emptyConfig = { collections: [], db: {} } as unknown as DeployConfig;

/** A `DeployIO` that records its output and answers prompts with `answers`, or fails when none is given. */
export function testIO({
  cwd,
  env,
  isTTY = false,
  confirm,
  select,
  multiselect,
  text,
  config = emptyConfig,
}: {
  cwd: string;
  env: DeployEnv;
  isTTY?: boolean;
  confirm?: boolean;
  select?: string;
  multiselect?: string[];
  /** The answer to a typed confirmation, which `deploy --replace-data` asks for. */
  text?: string;
  config?: DeployConfig;
}): TestIO {
  let out = '';
  let err = '';
  const opened: string[] = [];
  const asked: string[] = [];
  const choices: TestIO['choices'] = [];

  const answer = <T>(message: string, value: T | undefined): T => {
    asked.push(message);

    if (value === undefined) throw new Error(`Unexpected prompt: ${message}`);

    return value;
  };

  const prompts = {
    confirm: (message: string) => Promise.resolve(answer(message, confirm)),
    select: (message: string) => Promise.resolve(answer(message, select)),
    multiselect: (message: string, options: { value: string; label: string }[]) => {
      choices.push(options);

      return Promise.resolve(answer(message, multiselect));
    },
    text: (message: string) => Promise.resolve(answer(message, text)),
  };

  const io: DeployIO = {
    program: 'frogbot',
    cwd,
    env,
    isTTY,
    stdout: { write: (text: string) => (out += text) },
    stderr: { write: (text: string) => (err += text) },
    prompts,
    openBrowser: (url) => opened.push(url),
    wait: () => Promise.resolve(),
    loadConfig: () => Promise.resolve(config),
    exec: (command) => Promise.reject(new Error(`Unexpected command: ${command}`)),
    which: () => Promise.resolve(false),
  };

  const lines = (text: string) => text.split('\n').filter(Boolean);

  return { io, stdout: () => lines(out), stderr: () => lines(err), opened, asked, choices };
}

/**
 * A minimal app that passes the pre-checks. Its files share one modified time: the source archive
 * stores it, so two copies of an app upload the same number of bytes.
 */
export async function writeApp(root: string, files: Record<string, string> = {}): Promise<void> {
  const app = {
    'package.json': '{"name":"@acme/Deals App"}',
    'pnpm-lock.yaml': '',
    'src/frogbot.config.ts': 'export default {};',
    'src/page.tsx': 'export default 1;',
    ...files,
  };

  await writeFiles(root, app);

  for (const path of Object.keys(app)) await utimes(join(root, path), modifiedAt, modifiedAt);
}

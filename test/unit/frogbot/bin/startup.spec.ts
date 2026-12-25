import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const binPath = fileURLToPath(new URL('../../../../packages/frogbot/bin.js', import.meta.url));

const recorder = `
import { writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
const loaded = [];
registerHooks({
  load(url, context, next) {
    if (url.startsWith('file:')) loaded.push(url.split('?')[0]);
    return next(url, context);
  },
});
process.on('exit', () => writeFileSync(process.env.LOADED_MODULES, JSON.stringify(loaded)));
`;

const packageOf = (url: string) =>
  /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(url)?.[1] ?? 'frogbot';

describe('modules the frogbot CLI loads', () => {
  let folder: string;

  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'frogbot-startup-'));
  });

  afterAll(() => rm(folder, { recursive: true, force: true }));

  it.each([
    { command: '--version', more: [] },
    { command: '--help', more: [] },
    { command: 'status', more: [] },
    { command: 'nope', more: [] },
    { command: 'nope --json', more: [] },
    { command: 'up --port nope', more: ['semver'] },
  ])(
    'loads no Payload, AI or build packages for `frogbot $command`',
    async ({ command, more }) => {
      const output = path.join(folder, `${command}.json`);

      await execFileAsync(
        process.execPath,
        [
          '--import',
          `data:text/javascript,${encodeURIComponent(recorder)}`,
          binPath,
          ...command.split(' '),
        ],
        { cwd: folder, env: { ...process.env, LOADED_MODULES: output, XDG_STATE_HOME: folder } },
      ).catch(() => undefined);

      const loaded = JSON.parse(await readFile(output, 'utf8')) as string[];

      const packages = loaded.map(packageOf);

      expect([...new Set(packages)].sort()).toEqual(
        ['@next/env', 'esbuild', 'frogbot', 'tsx', ...more].sort(),
      );

      expect(packages.filter((name) => name === 'frogbot').length).toBeLessThan(50);
    },
    30_000,
  );
});

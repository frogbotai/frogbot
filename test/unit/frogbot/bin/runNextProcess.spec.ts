import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const runNextUrl = new URL(
  '../../../../packages/frogbot/dist/bin/runNext.js',
  import.meta.url,
).toString();

const fakeNext = `
process.on('SIGTERM', () => process.exit(5));
setTimeout(() => {}, 10_000);
console.log(JSON.stringify({
  pid: process.pid,
  args: process.argv.slice(2),
  signIn: process.env.FROGBOT_LOCAL_SIGN_IN,
}));
`;

describe('the process `frogbot start` and `frogbot dev` leave running', () => {
  let folder: string;

  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'frogbot-run-next-'));

    const nextBin = path.join(folder, 'node_modules', 'next', 'dist', 'bin');

    await mkdir(nextBin, { recursive: true });
    await writeFile(path.join(folder, 'next.config.mjs'), 'export default {};\n');
    await writeFile(path.join(nextBin, 'next'), fakeNext);
  });

  afterAll(() => rm(folder, { recursive: true, force: true }));

  it.each([
    { command: 'start', args: ['--port', '4000'], signIn: '0' },
    { command: 'dev', args: ['-H', '127.0.0.1'], signIn: '1' },
  ])('is Next alone for `$command`, with its signals and exit code', async (next) => {
    const script = `(await import(${JSON.stringify(runNextUrl)})).runNext(${JSON.stringify(next.command)}, ${JSON.stringify(next.args)})`;
    const child = spawn(process.execPath, ['--input-type=module', '--eval', script], {
      cwd: folder,
      stdio: ['ignore', 'pipe', 'inherit'],
    });

    const [output] = (await once(child.stdout, 'data')) as [Buffer];

    expect(JSON.parse(String(output))).toEqual({
      pid: child.pid,
      args: [next.command, ...next.args],
      signIn: next.signIn,
    });

    child.kill('SIGTERM');

    expect(await once(child, 'exit')).toEqual([5, null]);
  });
});

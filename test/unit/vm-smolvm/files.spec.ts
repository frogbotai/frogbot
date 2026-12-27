import { execFile } from 'node:child_process';
import {
  chmodSync,
  createReadStream,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { isFrogBotError } from '../../../packages/frogbot/src/errors/isFrogBotError.js';
import { checkFiles } from '../../../packages/frogbot/src/vm/testing-files.js';
import type { SmolvmMachineClient } from '../../../packages/vm-smolvm/src/client.js';
import { smolvmFiles } from '../../../packages/vm-smolvm/src/files.js';

const run = promisify(execFile);
const text = (value: string) => new TextEncoder().encode(value);

function hostClient(): SmolvmMachineClient {
  const unused = () => Promise.reject(new Error('not used'));

  return {
    url: 'host',
    machine: 'host',
    execs: {
      start: unused,
      read: unused,
      stdin: unused,
      resize: unused,
      delete: unused,
      list: unused,
    },
    async run({ command }) {
      const [file = 'sh', ...args] = command;

      try {
        const { stderr, stdout } = await run(file, args);

        return { exitCode: 0, stdout, stderr };
      } catch (error) {
        const failed = error as { code: number; stdout: string; stderr: string };

        return { exitCode: failed.code, stdout: failed.stdout, stderr: failed.stderr };
      }
    },
    files: {
      download: ({ path }) =>
        Promise.resolve().then(() => {
          if (statSync(path).isDirectory()) throw new Error('directory');

          return { type: 'application/octet-stream', body: createReadStream(path) };
        }),
      upload: ({ body, path }) => Promise.resolve().then(() => writeFileSync(path, body)),
    },
  };
}

let staged = 0;

function agentClient(): SmolvmMachineClient {
  const host = hostClient();

  return {
    ...host,
    files: {
      download: ({ path }) =>
        Promise.resolve().then(() => {
          if (!statSync(path).isDirectory()) {
            return { type: 'application/octet-stream', body: createReadStream(path) };
          }

          return {
            type: 'application/json',
            body: Readable.from([Buffer.from(JSON.stringify({ entries: [] }))]),
          };
        }),
      upload: ({ body, mode, path }) =>
        Promise.resolve().then(() => {
          staged += 1;

          const tmp = `${path}.smolvm-upload.${process.pid}.${staged}`;

          writeFileSync(tmp, body);
          renameSync(tmp, path);
          if (mode !== undefined) chmodSync(path, mode);
        }),
    },
  };
}

function outcome(result: PromiseSettledResult<unknown>): string {
  if (result.status === 'fulfilled') return 'won';

  return isFrogBotError(result.reason, 'vm.conflict') ? 'conflict' : String(result.reason);
}

describe.skipIf(process.platform !== 'linux')(
  'the smolvm file scripts, run by a real shell',
  () => {
    let cwd: string;

    beforeAll(() => {
      cwd = mkdtempSync(join(tmpdir(), 'vm-smolvm-files-'));
    });

    afterAll(() => rmSync(cwd, { recursive: true, force: true }));

    it('take over a lock an interrupted ifHash write left behind', async () => {
      const files = smolvmFiles(hostClient(), cwd);
      const { hash } = await files.write({
        path: 'locked.txt',
        body: new TextEncoder().encode('a'),
      });

      mkdirSync(join(cwd, 'locked.txt.frogbot-lock'));

      await expect(
        files.write({ path: 'locked.txt', body: new TextEncoder().encode('b'), ifHash: hash }),
      ).resolves.toMatchObject({ hash: expect.any(String) });
    }, 30_000);

    it('give up on a lock path that is not an empty directory', async () => {
      const files = smolvmFiles(hostClient(), cwd);
      const { hash } = await files.write({
        path: 'blocked.txt',
        body: new TextEncoder().encode('a'),
      });

      writeFileSync(join(cwd, 'blocked.txt.frogbot-lock'), 'not a lock');

      await expect(
        files.write({ path: 'blocked.txt', body: new TextEncoder().encode('b'), ifHash: hash }),
      ).rejects.toThrow('exited 6');
      expect((await readdir(cwd)).filter((name) => name.includes('.frogbot-'))).toEqual([
        'blocked.txt.frogbot-lock',
      ]);
    }, 30_000);

    it('pass the kit file cases', async () => {
      await expect(
        checkFiles({ cwd, files: smolvmFiles(hostClient(), cwd) } as never),
      ).resolves.toBeUndefined();
    });

    it('list names with spaces, newlines and pipes, and symlinks with their targets', async () => {
      const files = smolvmFiles(hostClient(), cwd);
      const dir = join(cwd, 'odd');

      await files.mkdir({ path: 'odd' });
      writeFileSync(join(dir, 'a b|c\nd.txt'), 'x');
      symlinkSync('a b|c\nd.txt', join(dir, 'link'));

      const listed = await files.list({ path: 'odd' });

      expect(listed.map(({ name, target, type }) => ({ name, type, target }))).toEqual([
        { name: 'a b|c\nd.txt', type: 'file', target: undefined },
        { name: 'link', type: 'symlink', target: 'a b|c\nd.txt' },
      ]);
      expect(await readdir(dir)).toHaveLength(2);

      await files.mkdir({ path: 'odd/target' });
      symlinkSync('target', join(dir, 'to-dir'));
      writeFileSync(join(dir, 'moving.txt'), 'm');
      await files.move({ from: 'odd/moving.txt', to: 'odd/to-dir' });

      expect(await files.stat({ path: 'odd/to-dir' })).toMatchObject({ type: 'file', size: 1 });
      expect(await files.list({ path: 'odd/target' })).toEqual([]);
      expect(await files.stat({ path: 'odd/link' })).toMatchObject({
        type: 'symlink',
        target: 'a b|c\nd.txt',
      });
    });

    it('keep the mode of a file an ifHash write or a plain write replaces', async () => {
      for (const files of [smolvmFiles(hostClient(), cwd), smolvmFiles(agentClient(), cwd)]) {
        await files.write({ path: 'run.sh', body: text('echo a') });
        chmodSync(join(cwd, 'run.sh'), 0o755);

        const plain = await files.write({ path: 'run.sh', body: text('echo b') });

        expect(statSync(join(cwd, 'run.sh')).mode & 0o777).toBe(0o755);

        await files.write({ path: 'run.sh', body: text('echo c'), ifHash: plain.hash });

        expect(statSync(join(cwd, 'run.sh')).mode & 0o777).toBe(0o755);

        rmSync(join(cwd, 'run.sh'));
      }
    });

    it('keep the mode of the file a plain write through a symlink replaces', async () => {
      const files = smolvmFiles(agentClient(), cwd);

      await files.write({ path: 'tool.sh', body: text('echo a') });
      chmodSync(join(cwd, 'tool.sh'), 0o755);
      symlinkSync('tool.sh', join(cwd, 'tool-link.sh'));
      await files.write({ path: 'tool-link.sh', body: text('echo b') });

      expect(statSync(join(cwd, 'tool-link.sh')).mode & 0o777).toBe(0o755);
    });

    it('give a lock that has gone stale to exactly one of two waiting ifHash writes', async () => {
      const files = smolvmFiles(hostClient(), cwd);
      const { hash } = await files.write({ path: 'stale.txt', body: text('base') });

      mkdirSync(join(cwd, 'stale.txt.frogbot-lock'));

      const results = await Promise.allSettled([
        files.write({ path: 'stale.txt', body: text('one'), ifHash: hash }),
        files.write({ path: 'stale.txt', body: text('two'), ifHash: hash }),
      ]);

      expect(results.map(outcome).sort()).toEqual(['conflict', 'won']);
      expect((await readdir(cwd)).filter((name) => name.startsWith('stale.txt'))).toEqual([
        'stale.txt',
      ]);
    }, 40_000);

    it('match ifHash on a file whose name has a backslash or a newline', async () => {
      const files = smolvmFiles(hostClient(), cwd);

      for (const name of ['back\\slash.txt', 'new\nline.txt']) {
        const { hash } = await files.write({ path: name, body: text('a') });

        await expect(
          files.write({ path: name, body: text('b'), ifHash: hash }),
          JSON.stringify(name),
        ).resolves.toEqual({ hash: expect.any(String) });
        expect(readFileSync(join(cwd, name), 'utf8')).toBe('b');
      }
    });

    it('stage an ifHash write under a short name, so a long but valid name works', async () => {
      const files = smolvmFiles(agentClient(), cwd);
      const name = `${'n'.repeat(196)}.txt`;
      const { hash } = await files.write({ path: name, body: text('a') });

      await expect(files.write({ path: name, body: text('b'), ifHash: hash })).resolves.toEqual({
        hash: expect.any(String),
      });
      expect(readFileSync(join(cwd, name), 'utf8')).toBe('b');
    });

    it('refuse to read a directory, or a symlink to one', async () => {
      const files = smolvmFiles(agentClient(), cwd);

      await files.mkdir({ path: 'real-dir' });
      symlinkSync('real-dir', join(cwd, 'dir-link'));

      await expect(files.read({ path: 'real-dir' })).rejects.toMatchObject({
        code: 'vm.is-a-directory',
      });
      await expect(files.read({ path: 'dir-link' })).rejects.toMatchObject({
        code: 'vm.is-a-directory',
      });
    });

    it('move a file onto itself as a no-op, as the fake VM does', async () => {
      const files = smolvmFiles(hostClient(), cwd);

      await files.write({ path: 'same.txt', body: text('keep me') });

      await expect(files.move({ from: 'same.txt', to: './same.txt' })).resolves.toBeUndefined();
      expect(readFileSync(join(cwd, 'same.txt'), 'utf8')).toBe('keep me');
    });
  },
);

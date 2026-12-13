import { execFile } from 'node:child_process';
import {
  createReadStream,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { checkFiles } from '../../../packages/frogbot/src/vm/testing-files.js';
import type { SmolvmMachineClient } from '../../../packages/vm-smolvm/src/client.js';
import { smolvmFiles } from '../../../packages/vm-smolvm/src/files.js';

const run = promisify(execFile);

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

describe.skipIf(process.platform !== 'linux')(
  'the smolvm file scripts, run by a real shell',
  () => {
    let cwd: string;

    beforeAll(() => {
      cwd = mkdtempSync(join(tmpdir(), 'vm-smolvm-files-'));
    });

    afterAll(() => rmSync(cwd, { recursive: true, force: true }));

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
      expect(await files.stat({ path: 'odd/link' })).toMatchObject({
        type: 'symlink',
        target: 'a b|c\nd.txt',
      });
    });
  },
);

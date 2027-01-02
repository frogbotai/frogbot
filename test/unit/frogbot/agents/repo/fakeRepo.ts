import { posix } from 'node:path';

import { vi } from 'vitest';

import { createDisk, fakeFiles } from '../../../../../packages/frogbot/src/vm/fake/files.js';

export const CWD = '/workspace';

/** A request whose `frogbot.vm.files` read one fake disk, rooted at `/workspace`. */
export function fakeRepo(tree: Record<string, string> = {}) {
  const disk = fakeFiles(createDisk(CWD), CWD);
  const reads: string[] = [];
  const files = {
    ...disk,
    read: (args: Parameters<typeof disk.read>[0]) => {
      reads.push(args.path);

      return disk.read(args);
    },
  };

  const warn = vi.fn();

  const put = async (path: string, text: string) => {
    await files.mkdir({ path: posix.dirname(posix.resolve(CWD, path)) });
    await files.write({ path, body: new TextEncoder().encode(text) });
  };

  const req = { frogbot: { vm: { files }, logger: { warn } } } as never;

  return {
    req,
    warn,
    reads,
    put,
    target: { req, overrideAccess: false, id: 'vm-1' },
    ready: Promise.all(Object.entries(tree).map(([path, text]) => put(path, text))),
  };
}

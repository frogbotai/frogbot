import { createHash } from 'node:crypto';
import { posix } from 'node:path';

import { frogbotError } from '../../errors/catalog.js';
import type { VMDirEntry, VMFiles, VMFileStat } from '../types.js';
import { settle } from './settle.js';

type Entry = { type: 'directory' } | { type: 'file'; data: Uint8Array; mode: number };

type Stored = Entry & { mtimeMs: number };

type Change = { path: string; type: 'remove' | 'write' };

/** One machine's files, in memory. */
export type FakeDisk = {
  entries: Map<string, Stored>;
  watchers: Set<(change: Change) => void>;
};

export function createDisk(cwd: string): FakeDisk {
  const disk: FakeDisk = {
    entries: new Map([['/', { type: 'directory', mtimeMs: Date.now() }]]),
    watchers: new Set(),
  };

  mkdirAll(disk, cwd);

  return disk;
}

export function copyDisk(disk: FakeDisk): FakeDisk {
  return { entries: new Map(disk.entries), watchers: new Set() };
}

export function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function notFound(path: string): never {
  throw frogbotError('vm.not-found', `Nothing is at '${path}'.`);
}

function statOf(entry: Stored): VMFileStat {
  return {
    type: entry.type,
    size: entry.type === 'file' ? entry.data.byteLength : 0,
    mtimeMs: entry.mtimeMs,
  };
}

function emit(disk: FakeDisk, change: Change): void {
  for (const watcher of disk.watchers) watcher(change);
}

function mkdirAll(disk: FakeDisk, path: string): void {
  if (path === '/') return;

  mkdirAll(disk, posix.dirname(path));

  const entry = disk.entries.get(path);

  if (entry?.type === 'file') {
    throw frogbotError('vm.not-a-directory', `'${path}' is a file, not a directory.`);
  }

  if (!entry) disk.entries.set(path, { type: 'directory', mtimeMs: Date.now() });
}

function parentOf(disk: FakeDisk, path: string): void {
  const parent = disk.entries.get(posix.dirname(path));

  if (!parent) notFound(posix.dirname(path));

  if (parent.type !== 'directory') {
    throw frogbotError('vm.not-a-directory', `'${posix.dirname(path)}' is not a directory.`);
  }
}

function under(path: string, root: string): boolean {
  return path === root || path.startsWith(root === '/' ? '/' : `${root}/`);
}

async function bytesOf(body: Uint8Array | ReadableStream<Uint8Array>): Promise<Uint8Array> {
  if (body instanceof Uint8Array) return body;

  return new Uint8Array(await new Response(body).arrayBuffer());
}

/** Reads a file the way `files.read` does, for the fake's own commands. */
export function readBytes(disk: FakeDisk, path: string): Uint8Array {
  const entry = disk.entries.get(path);

  if (!entry) notFound(path);

  if (entry.type !== 'file') throw frogbotError('vm.is-a-directory', `'${path}' is a directory.`);

  return entry.data;
}

/** Appends to a file, making it when missing, for the fake's `>>` and `>` redirects. */
export function appendBytes(
  disk: FakeDisk,
  path: string,
  data: Uint8Array,
  replace: boolean,
): void {
  parentOf(disk, path);

  const existing = disk.entries.get(path);

  if (existing?.type === 'directory') {
    throw frogbotError('vm.is-a-directory', `'${path}' is a directory.`);
  }

  const before = existing && !replace ? existing.data : new Uint8Array();
  const next = new Uint8Array(before.byteLength + data.byteLength);

  next.set(before);
  next.set(data, before.byteLength);
  disk.entries.set(path, { type: 'file', data: next, mode: 0o644, mtimeMs: Date.now() });
  emit(disk, { path, type: 'write' });
}

/** Makes every file call but `watch` throw `vm.not-running` while the machine isn't running. */
export function whenRunning(files: Required<VMFiles>, isRunning: () => boolean): Required<VMFiles> {
  const guard =
    <A, R>(call: (args: A) => Promise<R>) =>
    (args: A) =>
      isRunning()
        ? call(args)
        : Promise.reject(frogbotError('vm.not-running', 'The fake machine is not running.'));

  return {
    stat: guard(files.stat),
    list: guard(files.list),
    read: guard(files.read),
    write: guard(files.write),
    remove: guard(files.remove),
    move: guard(files.move),
    mkdir: guard(files.mkdir),
    watch: files.watch,
  };
}

/** `VMFiles` over a fake disk. Relative paths start at `cwd`. */
export function fakeFiles(disk: FakeDisk, cwd: string): Required<VMFiles> {
  const at = (path: string) => posix.resolve(cwd, path);

  return {
    stat({ path }) {
      return settle(() => {
        const entry = disk.entries.get(at(path));

        return entry ? statOf(entry) : null;
      });
    },
    list({ path }) {
      return settle(() => {
        const dir = at(path);
        const entry = disk.entries.get(dir);

        if (!entry) notFound(dir);

        if (entry.type !== 'directory') {
          throw frogbotError('vm.not-a-directory', `'${dir}' is not a directory.`);
        }

        const entries: VMDirEntry[] = [];

        for (const [each, stored] of disk.entries) {
          if (each !== dir && posix.dirname(each) === dir) {
            entries.push({ name: posix.basename(each), ...statOf(stored) });
          }
        }

        return entries.sort((a, b) => a.name.localeCompare(b.name));
      });
    },
    read({ path, range }) {
      return settle(() => {
        const file = at(path);
        const data = readBytes(disk, file);
        const slice = range ? data.slice(range.offset, range.offset + range.length) : data;

        return {
          stat: statOf(disk.entries.get(file)!),
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(slice);
              controller.close();
            },
          }),
        };
      });
    },
    async write({ body, ifHash, mode, path }) {
      const file = at(path);
      const data = await bytesOf(body);
      const existing = disk.entries.get(file);

      parentOf(disk, file);

      if (existing?.type === 'directory') {
        throw frogbotError('vm.is-a-directory', `'${file}' is a directory.`);
      }

      if (ifHash !== undefined && (!existing || sha256(existing.data) !== ifHash)) {
        throw frogbotError('vm.conflict', `'${file}' changed since it was read.`);
      }

      disk.entries.set(file, {
        type: 'file',
        data,
        mode: mode ?? (existing?.type === 'file' ? existing.mode : 0o644),
        mtimeMs: Date.now(),
      });

      emit(disk, { path: file, type: 'write' });

      return { hash: sha256(data) };
    },
    remove({ path }) {
      return settle(() => {
        const target = at(path);

        if (!disk.entries.has(target)) notFound(target);

        for (const each of [...disk.entries.keys()]) {
          if (under(each, target) && each !== '/') disk.entries.delete(each);
        }

        emit(disk, { path: target, type: 'remove' });
      });
    },
    move({ from, to }) {
      return settle(() => {
        const source = at(from);
        const destination = at(to);

        if (!disk.entries.has(source)) notFound(source);

        parentOf(disk, destination);

        if (disk.entries.get(destination)?.type === 'directory') {
          throw frogbotError('vm.is-a-directory', `'${destination}' is a directory.`);
        }

        if (disk.entries.get(source)?.type === 'directory') {
          if (disk.entries.has(destination)) {
            throw frogbotError('vm.not-a-directory', `'${destination}' is a file.`);
          }

          if (under(destination, source)) {
            throw frogbotError('vm.invalid', `Can't move '${source}' into itself.`);
          }
        }

        for (const [each, stored] of [...disk.entries]) {
          if (!under(each, source)) continue;

          disk.entries.delete(each);
          disk.entries.set(destination + each.slice(source.length), stored);
        }

        emit(disk, { path: source, type: 'remove' });
        emit(disk, { path: destination, type: 'write' });
      });
    },
    mkdir({ path }) {
      return settle(() => {
        mkdirAll(disk, at(path));
      });
    },
    watch({ path, signal }) {
      const root = at(path);
      const queue: Change[] = [];
      let wake: (() => void) | undefined;

      const watcher = (change: Change) => {
        if (!under(change.path, root)) return;

        queue.push(change);
        wake?.();
      };

      disk.watchers.add(watcher);

      return (async function* () {
        try {
          while (!signal.aborted) {
            const next = queue.shift();

            if (next) {
              yield next;
              continue;
            }

            await new Promise<void>((resolve) => {
              wake = resolve;
              signal.addEventListener('abort', () => resolve(), { once: true });
            });
          }
        } finally {
          disk.watchers.delete(watcher);
        }
      })();
    },
  };
}

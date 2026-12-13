import { createHash } from 'node:crypto';
import { posix } from 'node:path';

import { frogbotError, isFrogBotError } from 'frogbot';
import type { VMDirEntry, VMFiles, VMFileStat } from 'frogbot/vm';

import type { SmolvmMachineClient } from './client.js';
import { isSmolvmError, toWebStream } from './http.js';

/**
 * The file calls smolvm has no route for, as POSIX shell run in the machine. Each takes its paths as `$1` and `$2`,
 * and exits 3 when nothing is at the path, 4 when a directory was needed, and 5 when a file was.
 */
export const FILE_SCRIPTS = {
  stat: `[ -e "$1" ] || [ -L "$1" ] || exit 3
printf '%s\\0%s' "$(stat -c '%F|%s|%Y' -- "$1")" "$(if [ -L "$1" ]; then readlink -- "$1"; fi)"`,
  list: `[ -e "$1" ] || exit 3
[ -d "$1" ] || exit 4
find "$1" -mindepth 1 -maxdepth 1 -exec sh -c 'for p do printf "%s\\0%s\\0%s\\0" "$(stat -c "%F|%s|%Y" -- "$p")" "\${p##*/}" "$(if [ -L "$p" ]; then readlink -- "$p"; fi)"; done' sh {} +`,
  hash: `[ -e "$1" ] || exit 3
[ -d "$1" ] && exit 5
sha256sum -- "$1"`,
  remove: `[ -e "$1" ] || [ -L "$1" ] || exit 3
rm -rf -- "$1"`,
  move: `[ -e "$1" ] || [ -L "$1" ] || exit 3
mv -f -- "$1" "$2"`,
  mkdir: `if [ -e "$1" ] && [ ! -d "$1" ]; then exit 4; fi
mkdir -p -- "$1" 2>&1 | grep -q 'Not a directory' && exit 4
[ -d "$1" ]`,
} as const;

export type FileScript = keyof typeof FILE_SCRIPTS;

/** The argv that runs a file script: `sh -c <script> frogbot-vm <paths>`. */
export function fileCommand(script: FileScript, paths: string[]): string[] {
  return ['sh', '-c', FILE_SCRIPTS[script], 'frogbot-vm', ...paths];
}

function typeOf(described: string): VMFileStat['type'] {
  if (described === 'directory') return 'directory';
  if (described === 'symbolic link') return 'symlink';

  return 'file';
}

function parseStat(meta: string, target: string): VMFileStat {
  const [type = '', size = '0', mtime = '0'] = meta.split('|');

  return {
    type: typeOf(type),
    size: Number(size),
    mtimeMs: Number(mtime) * 1_000,
    ...(type === 'symbolic link' ? { target } : {}),
  };
}

function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function slice(
  body: ReadableStream<Uint8Array>,
  { length, offset }: { offset: number; length: number },
): ReadableStream<Uint8Array> {
  let position = 0;

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const start = Math.max(offset - position, 0);
        const end = Math.min(offset + length - position, chunk.byteLength);

        position += chunk.byteLength;

        if (end > start) controller.enqueue(chunk.subarray(start, end));
        if (position >= offset + length) controller.terminate();
      },
    }),
  );
}

async function bytesOf(body: Uint8Array | ReadableStream<Uint8Array>): Promise<Uint8Array> {
  if (body instanceof Uint8Array) return body;

  return new Uint8Array(await new Response(body).arrayBuffer());
}

/** `VMFiles` for one smolvm machine: reads and writes use its file routes, everything else a file script. */
export function smolvmFiles(client: SmolvmMachineClient, cwd: string): VMFiles {
  const at = (path: string) => posix.resolve(cwd, path);

  async function script(name: FileScript, paths: string[]): Promise<string> {
    const { exitCode, stderr, stdout } = await client.run({ command: fileCommand(name, paths) });

    if (exitCode === 0) return stdout;
    if (exitCode === 3) throw frogbotError('vm.not-found', `Nothing is at '${paths[0]}'.`);
    if (exitCode === 4) {
      throw frogbotError('vm.not-a-directory', `'${paths[0]}' is not a directory.`);
    }

    if (exitCode === 5) throw frogbotError('vm.is-a-directory', `'${paths[0]}' is a directory.`);

    throw new Error(
      `[vm-smolvm] files.${name} '${paths.join("' '")}' exited ${exitCode}: ${stderr}`,
    );
  }

  async function stat(path: string): Promise<VMFileStat | null> {
    try {
      const [meta = '', target = ''] = (await script('stat', [path])).split('\0');

      return parseStat(meta, target);
    } catch (error) {
      if (isFrogBotError(error, 'vm.not-found')) return null;

      throw error;
    }
  }

  return {
    stat: ({ path }) => stat(at(path)),
    async list({ path }) {
      const fields = (await script('list', [at(path)])).split('\0');
      const entries: VMDirEntry[] = [];

      for (let index = 0; index + 2 < fields.length; index += 3) {
        entries.push({
          name: fields[index + 1] ?? '',
          ...parseStat(fields[index] ?? '', fields[index + 2] ?? ''),
        });
      }

      return entries.sort((a, b) => a.name.localeCompare(b.name));
    },
    async read({ path, range, signal }) {
      const target = at(path);
      const found = await stat(target);

      if (!found) throw frogbotError('vm.not-found', `Nothing is at '${target}'.`);
      if (found.type === 'directory') {
        throw frogbotError('vm.is-a-directory', `'${target}' is a directory.`);
      }

      try {
        const download = await client.files.download({
          path: target,
          ...(signal ? { signal } : {}),
        });

        const body = toWebStream(download.body);

        return { stat: found, body: range ? slice(body, range) : body };
      } catch (error) {
        if (isSmolvmError(error, 404)) {
          throw frogbotError('vm.not-found', `Nothing is at '${target}'.`);
        }

        throw error;
      }
    },
    async write({ body, ifHash, mode, path }) {
      const target = at(path);

      if (ifHash !== undefined) {
        const current = await script('hash', [target]).catch((error: unknown) => {
          if (isFrogBotError(error, 'vm.not-found')) {
            throw frogbotError(
              'vm.conflict',
              `'${target}' doesn't exist, so it can't match \`ifHash\`.`,
            );
          }

          throw error;
        });

        if (current.split(/\s/)[0] !== ifHash) {
          throw frogbotError('vm.conflict', `'${target}' changed since it was read.`);
        }
      } else if ((await stat(target))?.type === 'directory') {
        throw frogbotError('vm.is-a-directory', `'${target}' is a directory.`);
      }

      const data = await bytesOf(body);

      await client.files.upload({
        path: target,
        body: data,
        ...(mode === undefined ? {} : { mode }),
      });

      return { hash: sha256(data) };
    },
    async remove({ path }) {
      await script('remove', [at(path)]);
    },
    async move({ from, to }) {
      await script('move', [at(from), at(to)]);
    },
    async mkdir({ path }) {
      await script('mkdir', [at(path)]);
    },
  };
}

import { createHash, randomUUID } from 'node:crypto';
import { posix } from 'node:path';

import { frogbotError, isFrogBotError } from 'frogbot';
import type { VMDirEntry, VMFiles, VMFileStat } from 'frogbot/vm';

import type { SmolvmMachineClient } from './client.js';
import { isSmolvmError, toWebStream } from './http.js';

/**
 * The file calls smolvm has no route for, as POSIX shell run in the machine. Each takes its paths as `$1` and `$2`.
 * It exits 3 when nothing is at a path, 4 when a directory was needed, 5 when a file was, 7 when `ifHash` doesn't
 * match, and 8 for a directory moved into itself, printing the path on stderr. An `ifHash` write takes a lock
 * directory next to the file. A lock older than 10 seconds, which an interrupted write left, is taken over by
 * renaming it first, so only one waiter gets it; the others conflict. Unless `$4` is set, the swap keeps the mode of
 * the file it replaces.
 */
export const FILE_SCRIPTS = {
  stat: `[ -e "$1" ] || [ -L "$1" ] || exit 3
printf '%s\\0%s\\0%s' "$(stat -c '%F|%s|%Y|%a' -- "$1")" "$(if [ -L "$1" ]; then readlink -- "$1"; fi)" "$(if [ -L "$1" ]; then stat -L -c '%F|%a' -- "$1" 2>/dev/null; fi)"`,
  list: `[ -e "$1" ] || exit 3
[ -d "$1" ] || exit 4
find "$1" -mindepth 1 -maxdepth 1 -exec sh -c 'for p do printf "%s\\0%s\\0%s\\0" "$(stat -c "%F|%s|%Y" -- "$p")" "\${p##*/}" "$(if [ -L "$p" ]; then readlink -- "$p"; fi)"; done' sh {} +`,
  swap: `lock="$1.frogbot-lock"
held() { rm -f -- "$2"; echo "$lock is held" >&2; exit 6; }
old() { at=$(stat -c %Y -- "$1" 2>/dev/null) || return 1; [ $(($(date +%s) - at)) -ge 10 ]; }
gone() { [ ! -e "$lock" ] && [ ! -L "$lock" ]; }
n=0
until mkdir "$lock" 2>/dev/null; do
  n=$((n + 1))
  if [ $((n % 20)) -eq 0 ] && old "$lock"; then
    if [ -L "$lock" ] || [ ! -d "$lock" ]; then gone || held "$@"; continue; fi
    stale="$lock.$$"
    mv -- "$lock" "$stale" 2>/dev/null || { rm -f -- "$2"; exit 7; }
    if ! old "$stale"; then [ -e "$lock" ] || mv -- "$stale" "$lock"; rm -f -- "$2"; exit 7; fi
    rmdir -- "$stale" 2>/dev/null || held "$@"
  fi
  [ "$n" -lt 1200 ] || held "$@"
  sleep 0.05
done
trap 'rmdir "$lock"' EXIT
if [ ! -e "$1" ]; then rm -f -- "$2"; exit 3; fi
if [ -d "$1" ]; then rm -f -- "$2"; exit 5; fi
if [ "$(sha256sum < "$1" | cut -d ' ' -f 1)" != "$3" ]; then rm -f -- "$2"; exit 7; fi
[ -n "$4" ] || chmod "$(stat -L -c %a -- "$1")" -- "$2"
mv -f -- "$2" "$1"`,
  remove: `[ -e "$1" ] || [ -L "$1" ] || exit 3
rm -rf -- "$1"`,
  move: `[ -e "$1" ] || [ -L "$1" ] || exit 3
[ "$1" != "$2" ] || exit 0
p=$(dirname -- "$2")
[ -e "$p" ] || { echo "$p" >&2; exit 3; }
[ -d "$p" ] || { echo "$p" >&2; exit 4; }
if [ -d "$2" ] && [ ! -L "$2" ]; then echo "$2" >&2; exit 5; fi
if [ -d "$1" ] && [ ! -L "$1" ]; then
  if [ -e "$2" ] || [ -L "$2" ]; then echo "$2" >&2; exit 4; fi
  case "$2/" in "$1"/*) echo "$2 is inside $1" >&2; exit 8;; esac
fi
if [ -L "$2" ]; then rm -f -- "$2"; fi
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

type Found = { stat: VMFileStat; mode?: number; resolved?: VMFileStat['type'] };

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
    const { exitCode, stderr, stdout } = await client
      .run({ command: fileCommand(name, paths), autoStart: false })
      .catch((error: unknown) => {
        if (isSmolvmError(error, 409)) {
          throw frogbotError('vm.not-running', `The machine '${client.machine}' isn't running.`);
        }

        throw error;
      });

    const path = stderr.trim() || paths[0];

    if (exitCode === 0) return stdout;
    if (exitCode === 3) throw frogbotError('vm.not-found', `Nothing is at '${path}'.`);
    if (exitCode === 4) throw frogbotError('vm.not-a-directory', `'${path}' is not a directory.`);
    if (exitCode === 5) throw frogbotError('vm.is-a-directory', `'${path}' is a directory.`);
    if (exitCode === 7) throw frogbotError('vm.conflict', `'${path}' changed since it was read.`);
    if (exitCode === 8) {
      throw frogbotError('vm.invalid', `Can't move a directory into itself: ${path}.`);
    }

    throw new Error(
      `[vm-smolvm] files.${name} '${paths.join("' '")}' exited ${exitCode}: ${stderr}`,
    );
  }

  async function stat(path: string): Promise<Found | null> {
    try {
      const [meta = '', target = '', followed = ''] = (await script('stat', [path])).split('\0');
      const [resolved, linkedMode] = followed.split('|');
      const mode = resolved ? linkedMode : meta.split('|')[3];

      return {
        stat: parseStat(meta, target),
        ...(mode ? { mode: Number.parseInt(mode, 8) } : {}),
        ...(resolved ? { resolved: typeOf(resolved) } : {}),
      };
    } catch (error) {
      if (isFrogBotError(error, 'vm.not-found')) return null;

      throw error;
    }
  }

  return {
    stat: async ({ path }) => (await stat(at(path)))?.stat ?? null,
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
      if (found.stat.type === 'directory' || found.resolved === 'directory') {
        throw frogbotError('vm.is-a-directory', `'${target}' is a directory.`);
      }

      try {
        const download = await client.files.download({
          path: target,
          ...(signal ? { signal } : {}),
        });

        const body = toWebStream(download.body);

        return { stat: found.stat, body: range ? slice(body, range) : body };
      } catch (error) {
        if (isSmolvmError(error, 404)) {
          throw frogbotError('vm.not-found', `Nothing is at '${target}'.`);
        }

        throw error;
      }
    },
    async write({ body, ifHash, mode, path }) {
      const target = at(path);

      const found = await stat(target);

      if (found?.stat.type === 'directory') {
        throw frogbotError('vm.is-a-directory', `'${target}' is a directory.`);
      }

      if (ifHash !== undefined && !found) {
        throw frogbotError(
          'vm.conflict',
          `'${target}' doesn't exist, so it can't match \`ifHash\`.`,
        );
      }

      const data = await bytesOf(body);
      const staged =
        ifHash === undefined
          ? target
          : posix.join(posix.dirname(target), `.frogbot-${randomUUID()}`);

      const kept =
        mode ??
        (ifHash === undefined && (found?.resolved ?? found?.stat.type) === 'file'
          ? found?.mode
          : undefined);

      await client.files.upload({
        path: staged,
        body: data,
        ...(kept === undefined ? {} : { mode: kept }),
      });

      if (ifHash !== undefined) {
        await script('swap', [target, staged, ifHash, mode === undefined ? '' : 'mode']).catch(
          (error: unknown) => {
            if (isFrogBotError(error, 'vm.not-found')) {
              throw frogbotError('vm.conflict', `'${target}' was removed since it was read.`);
            }

            throw error;
          },
        );
      }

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

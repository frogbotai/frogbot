import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { type Entry, openPromise, type ZipFile } from 'yauzl';

class ZipError extends Error {}

/** A path inside the folder: no absolute path, `..`, `.`, empty part, backslash or control character. */
export function isSafeEntry(name: string): boolean {
  // eslint-disable-next-line no-control-regex -- a zip entry name with a control character is refused
  if (!name || name.startsWith('/') || /[\\\u0000-\u001f]/.test(name)) return false;

  return name.split('/').every((part) => part && part !== '.' && part !== '..');
}

function clash(names: string[]): string | undefined {
  const seen = new Set<string>();

  for (const name of names) {
    if (seen.has(name)) return name;
    seen.add(name);
  }

  return names.find((name) =>
    name
      .split('/')
      .slice(0, -1)
      .some((_, i, parts) => seen.has(parts.slice(0, i + 1).join('/'))),
  );
}

async function listFiles(zip: ZipFile): Promise<Entry[]> {
  const files: Entry[] = [];

  for await (const entry of zip.eachEntry()) {
    if (!entry.fileName.endsWith('/')) files.push(entry);
  }

  return files;
}

function refuse(error: unknown): never {
  throw new ZipError((error as Error).message.replace(/\.$/, ''));
}

/**
 * Writes each file of the zip at `path` into `folder` through `place`, which returns its
 * destination relative to `folder` or `undefined` to skip it. Folders in the zip are skipped. A
 * name that would leave the folder, a name twice, or a destination that already exists is refused
 * with a `ZipError`, as is any damage; names are checked before anything is written.
 */
export async function unzipTo({
  path,
  folder,
  place = (name) => name,
}: {
  path: string;
  folder: string;
  place?: (name: string) => string | undefined;
}): Promise<{ name: string; size: number }[]> {
  const zip = await openPromise(path, { autoClose: false, strictFileNames: true }).catch(refuse);

  try {
    const files = await listFiles(zip).catch(refuse);
    const unsafe = files.find((file) => !isSafeEntry(file.fileName));

    if (unsafe) throw new ZipError(`it names a file outside the folder: ${unsafe.fileName}`);

    const twice = clash(files.map((file) => file.fileName));

    if (twice) throw new ZipError(`${twice} clashes with another name in it`);

    const written: { name: string; size: number }[] = [];

    for (const file of files) {
      const target = place(file.fileName);

      if (target === undefined) continue;

      const destination = join(folder, target);

      try {
        await mkdir(dirname(destination), { recursive: true });

        await pipeline(
          await zip.openReadStreamPromise(file),
          createWriteStream(destination, { flags: 'wx' }),
        );
      } catch (error) {
        const { code } = error as { code?: unknown };

        if (code === 'EEXIST' || code === 'ENOTDIR') {
          throw new ZipError(`${target} is already in the app`);
        }

        if (typeof code !== 'string') refuse(error);
        if (!code.startsWith('Z_')) throw error;

        throw new ZipError(`${file.fileName} is damaged`);
      }

      written.push({ name: file.fileName, size: file.uncompressedSize });
    }

    return written;
  } finally {
    zip.close();
  }
}

export { ZipError };

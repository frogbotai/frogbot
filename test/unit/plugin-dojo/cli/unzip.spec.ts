import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { strToU8, Zip, ZipPassThrough, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { unzipTo, ZipError } from '../../../../packages/plugins/plugin-dojo/src/cli/data/unzip.js';
import { tempDir } from './helpers.js';

const zipOf = (files: Record<string, string>) =>
  Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([n, t]) => [n, strToU8(t)]))));

const endOf = (zip: Buffer) => zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));

function streamedZipOf(files: Record<string, string>) {
  const chunks: Uint8Array[] = [];
  const zip = new Zip((_error, chunk) => chunks.push(chunk));

  for (const [name, text] of Object.entries(files)) {
    const file = new ZipPassThrough(name);

    zip.add(file);
    file.push(strToU8(text), true);
  }

  zip.end();

  return Buffer.concat(chunks);
}

function zip64Of(zip: Buffer) {
  const end = endOf(zip);
  const record = Buffer.alloc(56);
  const locator = Buffer.alloc(20);
  const last = Buffer.from(zip.subarray(end));
  const count = BigInt(last.readUInt16LE(10));

  record.writeUInt32LE(0x06064b50, 0);
  record.writeBigUInt64LE(44n, 4);
  record.writeUInt16LE(45, 12);
  record.writeUInt16LE(45, 14);
  record.writeBigUInt64LE(count, 24);
  record.writeBigUInt64LE(count, 32);
  record.writeBigUInt64LE(BigInt(last.readUInt32LE(12)), 40);
  record.writeBigUInt64LE(BigInt(last.readUInt32LE(16)), 48);

  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(end), 8);
  locator.writeUInt32LE(1, 16);

  last.fill(0xff, 8, 20);

  return Buffer.concat([zip.subarray(0, end), record, locator, last]);
}

async function unpack(zip: Buffer) {
  const dir = await tempDir();
  const path = join(dir, 'data.zip');
  const folder = join(dir, 'out');

  await writeFile(path, zip);

  return {
    folder,
    written: unzipTo({ path, folder }),
  };
}

describe('unzipTo', () => {
  const files = { 'frogbot.db': 'db', 'media/ünï.txt': 'text', 'media/empty.txt': '' };

  it.each([
    ['a streamed zip', streamedZipOf(files)],
    ['a zip64', zip64Of(streamedZipOf(files))],
  ])('unpacks %s', async (_, zip) => {
    const { folder, written } = await unpack(zip);

    expect(await written).toEqual(
      Object.entries(files).map(([name, text]) => ({ name, size: Buffer.byteLength(text) })),
    );

    for (const [name, text] of Object.entries(files)) {
      expect(await readFile(join(folder, name), 'utf8')).toBe(text);
    }
  });

  it.each(['../up.txt', '/root.txt', 'a/../b.txt', 'a//b.txt', './a.txt', 'a\\b.txt', 'ü\nb.txt'])(
    'refuses %j and writes nothing',
    async (name) => {
      const { folder, written } = await unpack(streamedZipOf({ 'frogbot.db': 'db', [name]: 'x' }));

      await expect(written).rejects.toBeInstanceOf(ZipError);
      await expect(readdir(folder)).rejects.toThrow('ENOENT');
    },
  );
});

describe('unzipTo on a damaged zip', () => {
  it('refuses a zip that stops short', async () => {
    const zip = streamedZipOf({ 'frogbot.db': 'db' });

    await expect((await unpack(zip.subarray(0, -30))).written).rejects.toBeInstanceOf(ZipError);
  });

  it('refuses a file larger than it says', async () => {
    const zip = streamedZipOf({ 'frogbot.db': 'the database' });

    zip.writeUInt32LE(3, zip.readUInt32LE(endOf(zip) + 16) + 24);

    await expect((await unpack(zip)).written).rejects.toBeInstanceOf(ZipError);
  });

  it("gives yauzl's reason for a compression it can't read", async () => {
    const zip = zipOf({ 'frogbot.db': 'db' });

    zip.writeUInt16LE(12, zip.readUInt32LE(endOf(zip) + 16) + 10);

    await expect((await unpack(zip)).written).rejects.toThrow('unsupported compression method: 12');
  });

  it('refuses an entry count larger than the directory', async () => {
    const zip = zipOf({ 'frogbot.db': 'db' });
    const end = endOf(zip);

    zip.writeUInt16LE(2, end + 8);
    zip.writeUInt16LE(2, end + 10);

    await expect((await unpack(zip)).written).rejects.toBeInstanceOf(ZipError);
  });

  it('refuses a local header offset past the end', async () => {
    const zip = zipOf({ 'frogbot.db': 'db' });
    const central = zip.readUInt32LE(endOf(zip) + 16);

    zip.writeUInt32LE(zip.length + 1000, central + 42);

    await expect((await unpack(zip)).written).rejects.toBeInstanceOf(ZipError);
  });

  it('refuses a file and a folder with the same name', async () => {
    const { written } = await unpack(zipOf({ media: 'file', 'media/a.png': 'png' }));

    await expect(written).rejects.toBeInstanceOf(ZipError);
  });
});

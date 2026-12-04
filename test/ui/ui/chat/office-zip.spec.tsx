import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { readZip } from '../../../../packages/ui/src/chat/panel/viewers/office-zip';

const MB = 1024 * 1024;
const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;

function zeroLocalSizes(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  expect(view.getUint32(0, true)).toBe(LOCAL);

  view.setUint32(18, 0, true);
  view.setUint32(22, 0, true);

  return bytes;
}

function endRecord(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;

  while (view.getUint32(end, true) !== END) end -= 1;

  return { end, size: view.getUint32(end + 12, true), start: view.getUint32(end + 16, true) };
}

function hideInsideStoredEntry(inner: Uint8Array): Uint8Array {
  const name = 'a.bin';
  const outer = zipSync({ [name]: [inner, { level: 0 }] });
  const base = 30 + name.length;
  const innerDirectory = endRecord(inner);
  const record = inner.slice(innerDirectory.start, innerDirectory.start + innerDirectory.size);
  const recordView = new DataView(record.buffer);

  expect(recordView.getUint32(0, true)).toBe(CENTRAL);

  recordView.setUint32(42, recordView.getUint32(42, true) + base, true);

  const directory = endRecord(outer);
  const out = new Uint8Array(outer.length + record.length);

  out.set(outer.subarray(0, directory.start + directory.size));
  out.set(record, directory.start + directory.size);

  out.set(
    outer.subarray(directory.start + directory.size),
    directory.start + directory.size + record.length,
  );

  const view = new DataView(out.buffer);
  const end = directory.end + record.length;

  view.setUint16(end + 8, view.getUint16(end + 8, true) + 1, true);
  view.setUint16(end + 10, view.getUint16(end + 10, true) + 1, true);
  view.setUint32(end + 12, directory.size + record.length, true);

  return out;
}

describe('readZip', () => {
  it('refuses a 101 MB entry whose local header declares 0 bytes', () => {
    const bomb = zeroLocalSizes(zipSync({ 'word/document.xml': new Uint8Array(101 * MB) }));

    expect(bomb.length).toBeLessThan(1_000_000);
    expect(unzipSync(bomb)['word/document.xml'].length).toBe(101 * MB);
    expect(() => readZip(bomb, () => false)).toThrow('too-large');
  }, 60_000);

  it('refuses a 101 MB entry hidden inside a stored entry, listed only in the central directory', () => {
    const bomb = hideInsideStoredEntry(zipSync({ 'word/document.xml': new Uint8Array(101 * MB) }));

    expect(bomb.length).toBeLessThan(1_000_000);
    expect(Object.keys(unzipSync(bomb))).toContain('word/document.xml');
    expect(() => readZip(bomb, () => false)).toThrow('too-large');
  }, 60_000);

  it('gives the viewers the same entries a central-directory reader sees', () => {
    const sheet = '<worksheet><c r="XFD1048576"/></worksheet>....';
    const bytes = zeroLocalSizes(
      zipSync({ 'xl/worksheets/sheet1.xml': [strToU8(sheet), { level: 0 }] }),
    );

    const entries = readZip(bytes, () => true);

    expect(strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml'])).toBe(sheet);
    expect(strFromU8(entries['xl/worksheets/sheet1.xml'] ?? new Uint8Array())).toBe(sheet);
  });

  it('reads stored and deflated entries and keeps only the wanted ones', () => {
    const bytes = zipSync({
      'a.xml': [strToU8('<a/>'), { level: 0 }],
      'b.xml': strToU8('<b>'.repeat(1000)),
      'c.xml': strToU8('<c/>'),
    });

    const entries = readZip(bytes, (name) => name !== 'c.xml');

    expect(
      Object.fromEntries(Object.entries(entries).map(([name, data]) => [name, strFromU8(data)])),
    ).toEqual({ 'a.xml': '<a/>', 'b.xml': '<b>'.repeat(1000) });
  });

  it('refuses bytes that are not a zip', () => {
    expect(() => readZip(strToU8('PK\u0003\u0004 not really'), () => true)).toThrow('invalid');
  });
});

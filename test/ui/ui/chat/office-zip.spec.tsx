import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { canonicalZip, readZip } from '../../../../packages/ui/src/chat/panel/viewers/office-zip';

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

function view(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function declareSmall(bytes: Uint8Array): Uint8Array {
  const { start } = endRecord(bytes);

  view(bytes).setUint32(22, 1000, true);
  view(bytes).setUint32(start + 24, 1000, true);

  return bytes;
}

function fillTo99MB(bytes: Uint8Array): Uint8Array {
  const block = 512 * 1024;
  const filler = zipSync({ '000': [new Uint8Array(block), { level: 0 }] });
  const { end: fillerEnd, start: fillerStart } = endRecord(filler);
  const { end, size, start } = endRecord(bytes);

  const records = Array.from({ length: (99 * MB) / block }, (_, index) => {
    const record = filler.slice(fillerStart, fillerEnd);

    record.set(strToU8(String(index).padStart(3, '0')), 46);
    view(record).setUint32(42, start, true);

    return record;
  });

  const out = Buffer.concat([
    bytes.subarray(0, start),
    filler.subarray(0, fillerStart),
    ...records,
    bytes.subarray(start),
  ]);

  const added = records.length * (fillerEnd - fillerStart);
  const at = end + fillerStart + added;
  const count = view(bytes).getUint16(end + 10, true) + records.length;

  view(out).setUint16(at + 8, count, true);
  view(out).setUint16(at + 10, count, true);
  view(out).setUint32(at + 12, size + added, true);
  view(out).setUint32(at + 16, start + fillerStart, true);

  return out;
}

function renameAll(bytes: Uint8Array, from: string, to: string): Uint8Array {
  const source = strToU8(from);
  const target = strToU8(to);

  expect(target.length).toBe(source.length);

  for (let at = 0; at <= bytes.length - source.length; at += 1) {
    if (source.every((byte, index) => bytes[at + index] === byte)) bytes.set(target, at);
  }

  return bytes;
}

const BIG = 2 * MB;
const big = () => new Uint8Array(BIG);

function extraCentralRecord(): Uint8Array {
  const bytes = renameAll(
    zipSync({ 'word/document.xml': strToU8('<small/>'), 'word/documenX.xml': big() }),
    'word/documenX.xml',
    'word/document.xml',
  );

  const { end } = endRecord(bytes);

  view(bytes).setUint16(end + 8, 1, true);
  view(bytes).setUint16(end + 10, 1, true);

  return bytes;
}

function splitCounts(): Uint8Array {
  const bytes = zipSync({ 'xl/a.xml': strToU8('<small/>'), 'xl/worksheets/sheet1.xml': big() });
  const { end } = endRecord(bytes);

  view(bytes).setUint16(end + 10, 1, true);

  return bytes;
}

function bytesBeforeEnd(): Uint8Array {
  const bytes = zipSync({ 'word/document.xml': strToU8('<small/>') });
  const { end } = endRecord(bytes);
  const out = new Uint8Array(bytes.length + 64);

  out.set(bytes.subarray(0, end));
  out.set(bytes.subarray(end), end + 64);

  return out;
}

describe('readZip', () => {
  it('refuses an end record that counts fewer entries than follow it (JSZip reads them all)', async () => {
    const bytes = extraCentralRecord();
    const jszip = await JSZip.loadAsync(bytes);

    expect((await jszip.file('word/document.xml')?.async('uint8array'))?.length).toBe(BIG);
    expect(() => readZip(bytes, () => false)).toThrow('invalid');
  });

  it('refuses split entry counts (fflate reads the count on this disk)', () => {
    const bytes = splitCounts();

    expect(unzipSync(bytes)['xl/worksheets/sheet1.xml']?.length).toBe(BIG);
    expect(() => readZip(bytes, () => false)).toThrow('invalid');
  });

  it('refuses bytes between the central directory and its end record', () => {
    expect(() => readZip(bytesBeforeEnd(), () => false)).toThrow('invalid');
  });

  it('refuses two entries with the same name', () => {
    const bytes = renameAll(
      zipSync({ 'a.xml': strToU8('<a/>'), 'b.xml': strToU8('<b/>') }),
      'b.xml',
      'a.xml',
    );

    expect(() => readZip(bytes, () => false)).toThrow('invalid');
  });

  it('refuses a ZIP64 locator before the end record', () => {
    const bytes = zipSync({ 'a.xml': strToU8('<a/>') });
    const { end, size, start } = endRecord(bytes);
    const out = new Uint8Array(bytes.length + 20);

    out.set(bytes.subarray(0, end));
    out.set(bytes.subarray(end), end + 20);
    view(out).setUint32(end, 0x07064b50, true);
    view(out).setUint32(end + 20 + 16, start, true);
    view(out).setUint32(end + 20 + 12, size, true);

    expect(() => readZip(out, () => false)).toThrow('invalid');
  });

  it('repacks an archive so the readers open exactly the entries it counted', async () => {
    const source = zipSync({ 'word/document.xml': strToU8('<w/>'), 'word/a.xml': strToU8('<a/>') });
    const canonical = canonicalZip(source);
    const jszip = await JSZip.loadAsync(canonical);

    expect(Object.keys(unzipSync(canonical)).sort()).toEqual(['word/a.xml', 'word/document.xml']);
    expect(await jszip.file('word/document.xml')?.async('string')).toBe('<w/>');
  });

  it.each([
    ['declares 0 bytes in its local header', zeroLocalSizes],
    ['declares 1,000 bytes in both headers', declareSmall],
    ['sits inside a stored entry, listed only in the central directory', hideInsideStoredEntry],
  ])('refuses an archive past 100 MB when the entry that crosses it %s', (_, disguise) => {
    const archive = (size: number) =>
      fillTo99MB(disguise(zipSync({ 'word/document.xml': new Uint8Array(size) })));

    expect(archive(MB + 1).length).toBeLessThan(1_000_000);
    expect(() => readZip(archive(MB - 4096), () => false)).not.toThrow();
    expect(() => readZip(archive(MB + 1), () => false)).toThrow('too-large');
  });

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

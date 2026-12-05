import { Inflate, zipSync } from 'fflate';

const MAX_ENTRIES = 10_000;
const MAX_EXPANDED_BYTES = 100 * 1024 * 1024;

/** Why an Office file can't be read: not a zip, or it expands past the limits. */
export class OfficeZipError extends Error {
  constructor(readonly reason: 'invalid' | 'too-large') {
    super(reason);
    this.name = 'OfficeZipError';
  }
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const CHUNK = 16 * 1024;

/** An entry as the central directory lists it. */
export type ZipEntry = {
  compressed: number;
  method: number;
  name: string;
  offset: number;
  size: number;
};

const names = new TextDecoder();

function centralDirectory(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;

  while (end >= 0 && end >= bytes.length - 22 - 0xffff && view.getUint32(end, true) !== END) {
    end -= 1;
  }

  if (end < 0 || view.getUint32(end, true) !== END) throw new OfficeZipError('invalid');

  const disk = view.getUint16(end + 8, true);
  const count = view.getUint16(end + 10, true);
  const size = view.getUint32(end + 12, true);
  let at = view.getUint32(end + 16, true);
  const entries: ZipEntry[] = [];
  const seen = new Set<string>();

  if (count > MAX_ENTRIES) throw new OfficeZipError('too-large');

  if (
    disk !== count ||
    at + size !== end ||
    (end >= 20 && view.getUint32(end - 20, true) === ZIP64_LOCATOR)
  ) {
    throw new OfficeZipError('invalid');
  }

  for (let index = 0; index < count; index += 1) {
    if (at + 46 > end || view.getUint32(at, true) !== CENTRAL) {
      throw new OfficeZipError('invalid');
    }

    const nameLength = view.getUint16(at + 28, true);
    const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLength));

    if (seen.has(name)) throw new OfficeZipError('invalid');

    seen.add(name);

    entries.push({
      method: view.getUint16(at + 10, true),
      compressed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      name,
      offset: view.getUint32(at + 42, true),
    });

    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }

  if (entries.length === 0 || at !== end) throw new OfficeZipError('invalid');

  return entries;
}

function entryData(bytes: Uint8Array, entry: ZipEntry): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { compressed, offset } = entry;

  if (offset + 30 > bytes.length || view.getUint32(offset, true) !== LOCAL) {
    throw new OfficeZipError('invalid');
  }

  const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);

  if (start + compressed > bytes.length) throw new OfficeZipError('invalid');

  return bytes.subarray(start, start + compressed);
}

/**
 * Unzips the entries `wanted` picks. It reads the central directory and inflates every entry it
 * lists while counting the real bytes, whatever sizes the archive declares, so it refuses one with
 * more than 10,000 entries or more than 100 MB expanded as soon as it gets there. It also refuses
 * any archive JSZip or fflate could read differently: split entry counts, a ZIP64 locator, bytes
 * around the directory, or a repeated name.
 */
export function readZip(
  bytes: Uint8Array,
  wanted: (name: string) => boolean,
  counted?: (entry: ZipEntry, data: Uint8Array, size: number) => void,
): Record<string, Uint8Array> {
  const out = Object.create(null) as Record<string, Uint8Array>;
  let expanded = 0;

  for (const entry of centralDirectory(bytes)) {
    const data = entryData(bytes, entry);
    const keep: Uint8Array[] | undefined = wanted(entry.name) ? [] : undefined;
    let size = 0;
    const count = (chunk: Uint8Array) => {
      expanded += chunk.length;
      size += chunk.length;

      if (expanded > MAX_EXPANDED_BYTES) throw new OfficeZipError('too-large');

      keep?.push(chunk);
    };

    if (entry.method === 0) count(keep ? data.slice() : data);
    else if (entry.method === 8) inflate(data, count);
    else throw new OfficeZipError('invalid');

    if (keep) out[entry.name] = join(keep);

    counted?.(entry, data, size);
  }

  return out;
}

/** An entry kept as it's stored in the archive, to inflate later with `inflateEntry`. */
export type DeferredEntry = { data: Uint8Array; method: number; size: number };

/**
 * Like `readZip`, and every entry still counts against the limits, but the entries `deferred`
 * picks are kept as stored rather than inflated, for a viewer to inflate only when it shows them,
 * such as a deck's images for the slides on screen.
 */
export function readZipParts(
  bytes: Uint8Array,
  wanted: (name: string) => boolean,
  deferred: (name: string) => boolean,
): { files: Record<string, Uint8Array>; deferred: Record<string, DeferredEntry> } {
  const kept = Object.create(null) as Record<string, DeferredEntry>;
  const files = readZip(
    bytes,
    (name) => wanted(name) && !deferred(name),
    (entry, data, size) => {
      if (deferred(entry.name)) kept[entry.name] = { data, method: entry.method, size };
    },
  );

  return { files, deferred: kept };
}

/** A deferred entry's bytes, inflated. It was counted when it was read, so its size is known. */
export function inflateEntry(entry: DeferredEntry): Uint8Array<ArrayBuffer> {
  if (entry.method === 0) return new Uint8Array(entry.data);

  const out: Uint8Array[] = [];
  let size = 0;

  inflate(entry.data, (chunk) => {
    size += chunk.length;

    if (size > entry.size) throw new OfficeZipError('too-large');

    out.push(chunk);
  });

  return new Uint8Array(join(out));
}

/** Entries from `readZip`, packed again as a stored archive, so a reader opens exactly what was counted. */
export function repackZip(files: Record<string, Uint8Array>): Uint8Array<ArrayBuffer> {
  return new Uint8Array(zipSync(files, { level: 0 }));
}

/** The archive repacked from exactly the entries `readZip` counted, for the readers to open. */
export function canonicalZip(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return repackZip(readZip(bytes, () => true));
}

function inflate(data: Uint8Array, count: (chunk: Uint8Array) => void) {
  const stream = new Inflate((chunk) => count(chunk));

  try {
    for (let at = 0; at < data.length; at += CHUNK) {
      stream.push(data.subarray(at, at + CHUNK), at + CHUNK >= data.length);
    }

    if (data.length === 0) stream.push(data, true);
  } catch (error) {
    throw error instanceof OfficeZipError ? error : new OfficeZipError('invalid');
  }
}

function join(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0];

  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;

  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }

  return out;
}

/** What a viewer says when an Office file can't be read. */
export function officeMessage(reason: OfficeZipError['reason'], label: string): string {
  return reason === 'too-large'
    ? `This ${label} file is too large to preview. Download it to open it.`
    : `This ${label} file couldn't be read. Download it to open it.`;
}

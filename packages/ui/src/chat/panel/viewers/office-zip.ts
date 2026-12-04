import { Unzip, UnzipInflate } from 'fflate';

const MAX_ENTRIES = 10_000;
const MAX_EXPANDED_BYTES = 100 * 1024 * 1024;

/** Why an Office file can't be read: not a zip, or it expands past the limits. */
export class OfficeZipError extends Error {
  constructor(readonly reason: 'invalid' | 'too-large') {
    super(reason);
    this.name = 'OfficeZipError';
  }
}

/** A `problem` check for Office files: they are zip archives, so they start with `PK\x03\x04`. */
export function zipProblem(label: string) {
  return (bytes: Uint8Array): string | undefined =>
    bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
      ? undefined
      : `This file isn't a readable ${label} file.`;
}

/**
 * Unzips the entries `wanted` picks. Every entry is inflated as a stream and counted, whatever
 * sizes the archive declares, so it refuses one with more than 10,000 entries or more than 100 MB
 * expanded as soon as it gets there.
 */
export function readZip(
  bytes: Uint8Array,
  wanted: (name: string) => boolean,
): Record<string, Uint8Array> {
  const chunks = new Map<string, Uint8Array[]>();
  let entries = 0;
  let expanded = 0;
  let failure: OfficeZipError | undefined;

  const unzip = new Unzip((file) => {
    entries += 1;

    if (failure || entries > MAX_ENTRIES) {
      failure ??= new OfficeZipError('too-large');

      return;
    }

    const keep: Uint8Array[] | undefined = wanted(file.name) ? [] : undefined;

    if (keep) chunks.set(file.name, keep);

    file.ondata = (error, chunk) => {
      if (failure) return;

      if (error) {
        failure = new OfficeZipError('invalid');

        return;
      }

      expanded += chunk.length;

      if (expanded > MAX_EXPANDED_BYTES) {
        failure = new OfficeZipError('too-large');
        file.terminate();

        return;
      }

      keep?.push(chunk);
    };

    file.start();
  });

  unzip.register(UnzipInflate);

  try {
    unzip.push(bytes, true);
  } catch {
    failure ??= new OfficeZipError('invalid');
  }

  if (failure) throw failure;

  if (entries === 0) throw new OfficeZipError('invalid');

  return Object.fromEntries([...chunks].map(([name, parts]) => [name, join(parts)]));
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
export function officeError(error: unknown, label: string): string {
  return error instanceof OfficeZipError && error.reason === 'too-large'
    ? `This ${label} file is too large to preview. Download it to open it.`
    : `This ${label} file couldn't be read. Download it to open it.`;
}

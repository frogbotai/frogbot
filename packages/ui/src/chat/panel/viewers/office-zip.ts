import { unzipSync } from 'fflate';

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
 * Unzips the entries `wanted` picks. It refuses an archive with more than 10,000 entries or one
 * whose entries declare more than 100 MB expanded, before inflating anything past that point.
 */
export function readZip(
  bytes: Uint8Array,
  wanted: (name: string) => boolean,
): Record<string, Uint8Array> {
  let entries = 0;
  let expanded = 0;
  let tooLarge = false;
  let files: Record<string, Uint8Array>;

  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        entries += 1;
        expanded += file.originalSize;
        if (entries > MAX_ENTRIES || expanded > MAX_EXPANDED_BYTES) tooLarge = true;

        return !tooLarge && wanted(file.name);
      },
    });
  } catch {
    throw new OfficeZipError('invalid');
  }

  if (tooLarge) throw new OfficeZipError('too-large');

  return files;
}

/** What a viewer says when an Office file can't be read. */
export function officeError(error: unknown, label: string): string {
  return error instanceof OfficeZipError && error.reason === 'too-large'
    ? `This ${label} file is too large to preview. Download it to open it.`
    : `This ${label} file couldn't be read. Download it to open it.`;
}

const UNITS = ['bytes', 'KB', 'MB', 'GB', 'TB'];

/** A file size as people read it, in powers of 1,024: `512 bytes`, `1.5 KB`, `10 MB`. */
export function formatBytes(bytes: number): string {
  if (bytes === 1) return '1 byte';

  let size = bytes;
  let unit = 0;

  while (size >= 1024 && unit < UNITS.length - 1) {
    size /= 1024;
    unit += 1;
  }

  return `${Number(size.toFixed(1))} ${UNITS[unit]}`;
}

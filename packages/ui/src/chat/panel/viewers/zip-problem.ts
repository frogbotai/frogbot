/** A `problem` check for Office files: they are zip archives, so they start with `PK\x03\x04`. */
export function zipProblem(label: string) {
  return (bytes: Uint8Array): string | undefined =>
    bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
      ? undefined
      : `This file isn't a readable ${label} file.`;
}

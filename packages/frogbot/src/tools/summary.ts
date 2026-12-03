/**
 * A summary line about one subject: `named` with the subject trimmed and quoted, or `generic` when the subject is
 * not text or is blank, so a line never reads `created issue ''`.
 */
export function quoted(
  value: unknown,
  named: (subject: string) => string,
  generic: string,
): string {
  return typeof value === 'string' && value.trim() !== '' ? named(`'${value.trim()}'`) : generic;
}

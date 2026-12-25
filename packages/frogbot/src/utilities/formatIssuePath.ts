/** Formats a Zod issue path as `messages[0].parts[0].type`, after `base` when given. */
export function formatIssuePath(path: readonly PropertyKey[], base = ''): string {
  return path.reduce<string>(
    (formatted, key) =>
      typeof key === 'number'
        ? `${formatted}[${key}]`
        : `${formatted}${formatted ? '.' : ''}${String(key)}`,
    base,
  );
}

/** A value as text to show: a string as it is, anything else as indented JSON. */
export function prettyJson(value: unknown): string {
  if (typeof value === 'string') return value;

  try {
    return JSON.stringify(value, null, 2) ?? '';
  } catch {
    return String(value);
  }
}

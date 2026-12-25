/** `value` trimmed, or undefined when it is blank or not a string. */
export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

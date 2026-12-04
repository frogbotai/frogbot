const MAX_SUBJECT = 40;

/**
 * A summary line about one subject: `named` with the subject quoted, its whitespace collapsed and
 * cut to 40 characters with an ellipsis, or `generic` when the subject is not text or is blank, so a
 * line never reads `created issue ''`.
 */
export function quoted(
  value: unknown,
  named: (subject: string) => string,
  generic: string,
): string {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

  if (!text) return generic;

  const characters = Array.from(text);
  const subject =
    characters.length > MAX_SUBJECT
      ? `${characters
          .slice(0, MAX_SUBJECT - 1)
          .join('')
          .trimEnd()}…`
      : text;

  return named(`'${subject}'`);
}

/**
 * A URL's host for a summary line, never its credentials, path, query or fragment; `undefined` when
 * the value isn't an absolute URL.
 */
export function host(value: unknown): string | undefined {
  return typeof value === 'string' && URL.canParse(value) ? new URL(value).hostname : undefined;
}

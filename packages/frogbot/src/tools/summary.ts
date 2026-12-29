const MAX_SUBJECT = 40;

const MAX_IDENTIFIER = 80;

function clean(value: unknown, max: number): string | undefined {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

  if (!text) return undefined;

  const characters = Array.from(text);

  return characters.length > max
    ? `${characters
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`
    : text;
}

/**
 * A summary line about free text the user or model wrote, such as a title or a query: `named` with
 * the subject in curly quotes, its whitespace collapsed and cut to 40 characters with an ellipsis,
 * or `generic` when the subject is not text or is blank, so a line never reads `created issue “”`.
 */
export function quoted(
  value: unknown,
  named: (subject: string) => string,
  generic: string,
): string {
  const subject = clean(value, MAX_SUBJECT);

  return subject ? named(`“${subject}”`) : generic;
}

/**
 * A summary line about an identifier or a host, such as `OPS-12`, `acme/web#12` or `example.com`:
 * `named` with it unquoted, its whitespace collapsed and cut to 80 characters, or `generic` when it
 * is not text or is blank.
 */
export function bare(value: unknown, named: (subject: string) => string, generic: string): string {
  const subject = clean(value, MAX_IDENTIFIER);

  return subject ? named(subject) : generic;
}

/**
 * A URL's host for a summary line, without `www.` and never its credentials, path, query or
 * fragment; `undefined` when the value isn't an absolute URL with a host.
 */
export function host(value: unknown): string | undefined {
  if (typeof value !== 'string' || !URL.canParse(value)) return undefined;

  return new URL(value).hostname.replace(/^www\./, '') || undefined;
}

/** A summary for a tool whose calls have no subject to name: `words` for one call, then `words 3 times`. */
export function times(words: string): (args: { calls: readonly unknown[] }) => string {
  return ({ calls }) => (calls.length === 1 ? words : `${words} ${calls.length} times`);
}

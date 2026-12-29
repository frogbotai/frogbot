const ALLOWED_HEADERS = new Set([
  'retry-after',
  'retry-after-ms',
  'x-should-retry',
  'x-request-id',
]);

/** The upstream headers a client may see, with lowercase names. */
export function filterResponseHeaders(
  headers: Record<string, string> = {},
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers)
      .map(([name, value]) => [name.toLowerCase(), value])
      .filter(([name]) => ALLOWED_HEADERS.has(name)),
  ) as Record<string, string>;
}

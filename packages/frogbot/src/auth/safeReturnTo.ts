/**
 * `value` as a path on the site at `origin`, such as `/orders?page=2`. `null` when it points
 * anywhere else, so a "return to" link can't send people to another site.
 */
export function safeReturnTo(value: string, origin: string): string | null {
  const site = URL.parse(origin)?.origin;
  const url = URL.parse(value, site);

  if (
    !url ||
    !value ||
    value !== value.trim() ||
    /[\\\p{Cc}]/u.test(value) ||
    url.origin !== site ||
    url.pathname.startsWith('//') ||
    url.username ||
    url.password
  ) {
    return null;
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

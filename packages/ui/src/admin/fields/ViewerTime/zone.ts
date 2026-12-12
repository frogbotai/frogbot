/** The cookie that tells the server the viewer's time zone, so it renders dates as the browser will. */
export const TIME_ZONE_COOKIE = 'frogbot-tz';

/** `zone` when it is a time zone `Intl` knows, else `undefined`. */
export function validTimeZone(zone: unknown): string | undefined {
  if (typeof zone !== 'string' || !zone) return undefined;

  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** The zone saved in a `Cookie` header or `document.cookie` string. */
export function readTimeZoneCookie(cookies: string): string | undefined {
  const entry = cookies
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${TIME_ZONE_COOKIE}=`));

  if (!entry) return undefined;

  try {
    return validTimeZone(decodeURIComponent(entry.slice(TIME_ZONE_COOKIE.length + 1)));
  } catch {
    return undefined;
  }
}

/** The viewer's zone: the `frogbot-tz` cookie's, else the app's `defaultTimezone`, else UTC. */
export function viewerTimeZone({
  cookie,
  defaultTimezone,
}: {
  cookie?: unknown;
  defaultTimezone?: unknown;
}): string {
  return validTimeZone(cookie) ?? validTimeZone(defaultTimezone) ?? 'UTC';
}

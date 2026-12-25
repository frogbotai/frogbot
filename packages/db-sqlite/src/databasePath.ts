import { fileURLToPath } from 'node:url';

/**
 * The path a `file:` URL names, as libSQL reads it: `file:./my%20app.db` → `./my app.db`. A URL with a host, such as
 * `file://data.db`, names no file: libSQL refuses it.
 */
export function databasePath(url: string): string {
  const [location] = url.split('?');

  return /^file:\/\/(localhost)?\//i.test(location)
    ? fileURLToPath(location)
    : decodeURIComponent(location.slice('file:'.length));
}

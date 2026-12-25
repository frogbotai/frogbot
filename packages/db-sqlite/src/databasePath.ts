import { fileURLToPath } from 'node:url';

/** The path a `file:` URL names, as libSQL reads it: `file:./my%20app.db` → `./my app.db`. */
export function databasePath(url: string): string {
  const [location] = url.split('?');

  return location.startsWith('file://')
    ? fileURLToPath(location)
    : decodeURIComponent(location.slice('file:'.length));
}

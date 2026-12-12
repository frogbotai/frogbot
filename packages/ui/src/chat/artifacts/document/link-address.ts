import { formatUrl } from '@lexical/link';

const LINK_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/** Whether a document link may point at `url`: an absolute web, email or phone address. */
export function isLinkAddress(url: string): boolean {
  if ([...url].some((char) => char <= '\u001f' || char === '\u007f')) return false;

  try {
    return LINK_SCHEMES.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

/**
 * The address a typed link points at, completed the way Lexical's `formatUrl` does (`example.com`
 * gets `https://`, an email gets `mailto:`, a phone number gets `tel:`), with `localhost:3000` or
 * `example.com:8080` read as a host and port. `undefined` when the result isn't a valid link address, such as `javascript:`.
 */
export function linkAddress(typed: string): string | undefined {
  const text = typed.trim();

  if (!text) return undefined;

  const hostAndPort = /^(?:localhost|[a-z\d-]+(?:\.[a-z\d-]+)+):\d+(?:[/?#]|$)/i.test(text);
  const url = hostAndPort ? `https://${text}` : formatUrl(text);

  return isLinkAddress(url) ? url : undefined;
}

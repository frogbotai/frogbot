import type { FrogBotRequest } from 'frogbot';
import { hmacMatches } from 'frogbot/pieces';

/** Checks GitHub's `x-hub-signature-256`: `sha256=` and the hex HMAC-SHA256 of the raw body. */
export function validSignature({
  body,
  headers,
  secret,
}: {
  body: string | Buffer;
  headers: Headers;
  secret: string;
}): boolean {
  const header = headers.get('x-hub-signature-256');

  if (!header?.startsWith('sha256=')) return false;

  return hmacMatches({
    secret,
    body,
    signature: header.slice('sha256='.length),
    encoding: 'hex',
  });
}

export async function verifyGithubWebhook({
  req,
  options,
}: {
  req: FrogBotRequest;
  options: { webhookSecret?: string };
}) {
  if (req.routeParams?.subscription) return true;

  const clone = req.clone;

  if (!options.webhookSecret || typeof clone !== 'function') return false;

  try {
    const body = await clone.call(req).text();

    return validSignature({ body, headers: req.headers, secret: options.webhookSecret });
  } catch {
    return false;
  }
}

export function parseGithubWebhook(req: FrogBotRequest) {
  return { event: req.headers.get('x-github-event') ?? '' };
}

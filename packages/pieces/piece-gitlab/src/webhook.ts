import { createHash, timingSafeEqual } from 'node:crypto';

import type { FrogBotRequest } from 'frogbot';
import { hmacMatches } from 'frogbot/pieces';

const toleranceSeconds = 5 * 60;

/** Compares a supplied secret token with the expected one in constant time. */
export function sameSecret(supplied: string | null, expected: string): boolean {
  if (!supplied) return false;

  const a = createHash('sha256').update(supplied).digest();
  const b = createHash('sha256').update(expected).digest();

  return timingSafeEqual(a, b);
}

/**
 * Checks a Standard Webhooks `webhook-signature`: HMAC-SHA256 over
 * `{webhook-id}.{webhook-timestamp}.{body}` with the `whsec_` signing token, within five minutes.
 */
export function validSignature({
  body,
  headers,
  signingToken,
  now = Date.now(),
}: {
  body: string;
  headers: Headers;
  signingToken: string;
  now?: number;
}): boolean {
  const id = headers.get('webhook-id');
  const timestamp = headers.get('webhook-timestamp');
  const signature = headers.get('webhook-signature');

  if (!id || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > toleranceSeconds) return false;

  const secret = Buffer.from(signingToken.replace(/^whsec_/, ''), 'base64');
  const signed = `${id}.${timestamp}.${body}`;

  return signature
    .split(' ')
    .filter((candidate) => candidate.startsWith('v1,'))
    .some((candidate) =>
      hmacMatches({
        secret,
        body: signed,
        signature: candidate.slice('v1,'.length),
        encoding: 'base64',
      }),
    );
}

/** The delivery's ID for deduplication: `webhook-id`, then `Idempotency-Key`, then a body hash. */
export function deliveryId(headers: Headers, body: string): string {
  return (
    headers.get('webhook-id') ??
    headers.get('idempotency-key') ??
    createHash('sha256').update(body).digest('hex')
  );
}

/**
 * Verifies a delivery to the piece's own webhook URL: it passes when either the signing token's
 * `webhook-signature` or the secret token's `X-Gitlab-Token` matches. Trigger subscriptions check
 * their own hook's token in `run`.
 */
export async function verifyGitlabWebhook({
  req,
  options,
}: {
  req: FrogBotRequest;
  options: { webhookSecret?: string; webhookSigningToken?: string };
}): Promise<boolean> {
  if (req.routeParams?.subscription) return true;

  if (
    options.webhookSecret &&
    sameSecret(req.headers.get('x-gitlab-token'), options.webhookSecret)
  ) {
    return true;
  }

  if (!options.webhookSigningToken || !req.headers.get('webhook-signature')) return false;

  const clone = req.clone;

  if (typeof clone !== 'function') return false;

  try {
    const body = await clone.call(req).text();

    return validSignature({
      body,
      headers: req.headers,
      signingToken: options.webhookSigningToken,
    });
  } catch {
    return false;
  }
}

export function parseGitlabWebhook(req: FrogBotRequest) {
  return { event: req.headers.get('x-gitlab-event') ?? '' };
}

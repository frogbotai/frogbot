import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export type HmacMatchesProps = {
  /** @default 'sha256' */
  algorithm?: string;
  secret: string | Buffer;
  /** Exactly what the vendor signs, usually the raw request body. */
  body: string | Buffer;
  /** The signature the vendor sent, without a prefix such as `sha256=`. */
  signature: string | null | undefined;
  encoding: 'hex' | 'base64';
};

/**
 * Whether a webhook signature is the HMAC of `body`, compared in constant time. A missing or
 * malformed signature is `false`; it never throws.
 */
export function hmacMatches({
  algorithm = 'sha256',
  secret,
  body,
  signature,
  encoding,
}: HmacMatchesProps): boolean {
  if (!signature) return false;

  const expected = Buffer.from(createHmac(algorithm, secret).update(body).digest(encoding));
  const received = Buffer.from(signature);

  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** A `dedupeKey` for events whose vendor sends no delivery ID: a hash of the payload's JSON. */
export function payloadDedupeKey(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

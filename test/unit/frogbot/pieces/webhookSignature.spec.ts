import { createHash, createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  hmacMatches,
  payloadDedupeKey,
} from '../../../../packages/frogbot/src/pieces/webhookSignature.js';

const secret = 'webhook-secret';
const body = '{"id":1}';

const sign = (encoding: 'hex' | 'base64', algorithm = 'sha256') =>
  createHmac(algorithm, secret).update(body).digest(encoding);

describe('hmacMatches', () => {
  it.each(['hex', 'base64'] as const)('accepts a %s signature of the body', (encoding) => {
    const signature = sign(encoding);

    expect(hmacMatches({ secret, body, signature, encoding })).toBe(true);
    expect(hmacMatches({ secret, body: Buffer.from(body), signature, encoding })).toBe(true);
    expect(hmacMatches({ secret, body: `${body} `, signature, encoding })).toBe(false);
    expect(hmacMatches({ secret: 'other', body, signature, encoding })).toBe(false);
    expect(hmacMatches({ secret, body, signature: `${signature}zz`, encoding })).toBe(false);
  });

  it('signs with the algorithm the vendor names', () => {
    const signature = sign('base64', 'sha1');

    expect(hmacMatches({ algorithm: 'sha1', secret, body, signature, encoding: 'base64' })).toBe(
      true,
    );
    expect(hmacMatches({ secret, body, signature, encoding: 'base64' })).toBe(false);
  });

  it.each([null, undefined, '', 'abc', 'not hex', 'é'.repeat(64)])(
    'refuses a missing or malformed signature: %j',
    (signature) => {
      expect(hmacMatches({ secret, body, signature, encoding: 'hex' })).toBe(false);
      expect(hmacMatches({ secret, body, signature, encoding: 'base64' })).toBe(false);
    },
  );
});

describe('payloadDedupeKey', () => {
  it("hashes the payload's JSON, so a redelivery has the same key", () => {
    const event = { type: 'issue', id: 1 };

    expect(payloadDedupeKey(event)).toBe(
      createHash('sha256').update('{"type":"issue","id":1}').digest('hex'),
    );
    expect(payloadDedupeKey({ ...event })).toBe(payloadDedupeKey(event));
    expect(payloadDedupeKey({ ...event, id: 2 })).not.toBe(payloadDedupeKey(event));
  });
});

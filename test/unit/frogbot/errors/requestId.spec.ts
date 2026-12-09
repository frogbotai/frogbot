import { describe, expect, it } from 'vitest';

import {
  problemResponse,
  requestIdFor,
} from '../../../../packages/frogbot/src/errors/afterError.js';
import { frogbotError } from '../../../../packages/frogbot/src/errors/catalog.js';

describe('requestIdFor', () => {
  it('keeps the incoming X-Request-Id', () => {
    expect(requestIdFor({ headers: new Headers({ 'x-request-id': 'req-in' }) })).toBe('req-in');
  });

  it('gives one request the same generated id, so a warning and its Problem match', () => {
    const req = { headers: new Headers() };
    const warned = requestIdFor(req);

    expect(warned).toMatch(/^req_[0-9a-f]{16}$/);
    expect(requestIdFor(req)).toBe(warned);
    expect(requestIdFor({ headers: new Headers() })).not.toBe(warned);
    expect(problemResponse(frogbotError('oauth.claims'), { req }).headers.get('x-request-id')).toBe(
      warned,
    );
  });
});

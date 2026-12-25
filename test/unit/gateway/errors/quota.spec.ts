import { APICallError } from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';

import { isInsufficientQuota } from '../../../../packages/gateway/src/errors/index.js';

const refusal = (data: unknown) =>
  new APICallError({
    message: 'You exceeded your current quota',
    url: 'https://api.openai.com/v1/responses',
    requestBodyValues: {},
    statusCode: 429,
    data,
  });

describe('isInsufficientQuota', () => {
  it.each([
    ['code', { error: { code: 'insufficient_quota' } }, true],
    ['type', { error: { type: 'insufficient_quota' } }, true],
    ['another code', { error: { code: 'rate_limit_exceeded', type: 'requests' } }, false],
    ['no error', {}, false],
    ['no data', undefined, false],
  ])('reads the parsed reply: %s', (_, data, expected) => {
    expect(isInsufficientQuota(refusal(data))).toBe(expected);
  });
});

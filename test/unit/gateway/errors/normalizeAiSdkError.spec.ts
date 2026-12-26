import { APICallError } from '@ai-sdk/provider';
import { RetryError } from 'ai';
import { describe, expect, it } from 'vitest';

import { RateLimitExceededError } from '../../../../packages/gateway/src/errors/gatewayError.js';
import { headersForError } from '../../../../packages/gateway/src/errors/normalizeAiSdkError.js';

const apiCallError = (overrides: Partial<ConstructorParameters<typeof APICallError>[0]> = {}) =>
  new APICallError({
    message: 'upstream failed',
    url: 'https://api.example.test/v1/x',
    requestBodyValues: {},
    ...overrides,
  });

describe('headersForError', () => {
  it('uses policy retry timing', () => {
    expect(
      headersForError(new RateLimitExceededError({ kind: 'rpm', retryAfterSeconds: 17 }), 429)[
        'retry-after'
      ],
    ).toBe('17');
  });

  it('forwards retry-after from a plain APICallError', () => {
    const err = apiCallError({ statusCode: 429, responseHeaders: { 'retry-after': '12' } });
    const headers = headersForError(err, 429);

    expect(headers['retry-after']).toBe('12');
    expect(headers['x-should-retry']).toBe('true');
  });

  it('reads upstream header names in any case', () => {
    const err = apiCallError({ statusCode: 429, responseHeaders: { 'Retry-After': '3' } });

    expect(headersForError(err, 429)).toMatchObject({
      'retry-after': '3',
      'retry-after-ms': '3000',
    });
  });

  it('unwraps RetryError to forward the wrapped APICallError responseHeaders', () => {
    const wrapped = apiCallError({ statusCode: 429, responseHeaders: { 'retry-after': '45' } });
    const retryError = new RetryError({
      message: 'Failed after 3 attempts.',
      reason: 'maxRetriesExceeded',
      errors: [wrapped, wrapped, wrapped],
    });

    const headers = headersForError(retryError, 429);

    expect(headers['retry-after']).toBe('45');
    expect(headers['x-should-retry']).toBe('true');
  });

  it('synthesizes a default retry-after when RetryError wraps a non-APICallError', () => {
    const retryError = new RetryError({
      message: 'Failed after 3 attempts with non-retryable error: boom',
      reason: 'errorNotRetryable',
      errors: [new Error('boom'), new Error('boom')],
    });

    const headers = headersForError(retryError, 502);

    expect(headers['retry-after']).toBe('5');
    expect(headers['x-should-retry']).toBe('true');
  });
});

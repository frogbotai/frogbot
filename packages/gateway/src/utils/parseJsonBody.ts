import type { Context } from 'hono';

import { isGatewayError, RequestValidationError } from '../errors/gatewayError.js';
import { limitRequestBody } from './streamBodyLimit.js';

/** Default request-body cap for JSON routes (10 MB). */
export const DEFAULT_MAX_JSON_BODY_BYTES = 10 * 1024 * 1024;

/**
 * Parses a JSON body of at most `maxBodyBytes`. Malformed JSON is a 400 `RequestValidationError`
 * instead of a raw `SyntaxError` that would answer 500.
 */
export async function parseJsonBody(c: Context, maxBodyBytes?: number): Promise<unknown> {
  const request = limitRequestBody(c.req.raw, maxBodyBytes ?? DEFAULT_MAX_JSON_BODY_BYTES);

  try {
    return await request.json();
  } catch (e) {
    if (isGatewayError(e)) {
      throw e;
    }

    const message =
      e instanceof SyntaxError
        ? `Request body is not valid JSON: ${e.message}`
        : 'Request body is not valid JSON';

    throw new RequestValidationError({ message, param: '(body)' });
  }
}

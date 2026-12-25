import type { ErrorHandler } from 'hono';

import { ensureRequestId } from '../utils/requestId.js';
import { isClientAbort } from './clientAbort.js';
import { toAnthropicErrorResponse, toContentfulStatus, toOpenAIErrorResponse } from './envelope.js';
import { headersForError } from './normalizeAiSdkError.js';

function errorHandler(
  toErrorResponse: typeof toOpenAIErrorResponse | typeof toAnthropicErrorResponse,
): ErrorHandler {
  return (err, c) => {
    if (isClientAbort(err, c.req.raw.signal)) return new Response(null, { status: 499 });

    const requestId = ensureRequestId(c.req.raw);
    const { body, status } = toErrorResponse(err, { requestId });

    c.header('x-request-id', requestId);

    for (const [name, value] of Object.entries(headersForError(err, status))) {
      c.header(name, value);
    }

    return c.json(body, toContentfulStatus(status));
  };
}

export const openAIErrorHandler = errorHandler(toOpenAIErrorResponse);

export const anthropicErrorHandler = errorHandler(toAnthropicErrorResponse);

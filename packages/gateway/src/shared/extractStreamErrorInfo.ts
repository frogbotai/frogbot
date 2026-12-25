import type { ErrorResponseOptions } from '../errors/envelope.js';
import { isGatewayError } from '../errors/gatewayError.js';
import { maybeMaskMessage, redactKeyFragments } from '../errors/maskMessage.js';
import {
  isUpstreamSuccessStatus,
  statusToAnthropicType,
  statusToOpenAIType,
} from '../errors/statusMaps.js';
import { unwrapRetryError } from '../errors/unwrapRetryError.js';
import { isProduction } from './runtimeDetection.js';

type StreamErrorInfo = {
  message: string;
  type: string;
  code: string | null;
};

function errorStatusCode(error: Error): number | undefined {
  if (isGatewayError(error)) return error.status;

  const { statusCode } = error as { statusCode?: unknown };

  if (typeof statusCode !== 'number') return undefined;

  return isUpstreamSuccessStatus(statusCode) ? 502 : statusCode;
}

function errorCode(error: Error, statusCode: number | undefined): string | null {
  if (isGatewayError(error)) return error.code;

  return statusCode !== undefined ? String(statusCode) : null;
}

function describeError(cause: unknown): { message?: string; status?: number; code: string | null } {
  if (cause instanceof Error) {
    const status = errorStatusCode(cause);

    return { message: cause.message, status, code: errorCode(cause, status) };
  }

  if (typeof cause === 'string') return { message: cause, code: null };

  const { message, code } = (cause ?? {}) as Record<string, unknown>;

  return {
    message: typeof message === 'string' ? message : undefined,
    code: typeof code === 'string' ? code : null,
  };
}

function readStreamError(
  error: unknown,
  opts: ErrorResponseOptions,
  typeForStatus: (status: number) => string,
): StreamErrorInfo {
  const { message, status = 500, code } = describeError(unwrapRetryError(error));
  const text = redactKeyFragments(message || 'An error occurred during streaming');

  return {
    message: maybeMaskMessage(text, {
      status,
      requestId: opts.requestId,
      production: opts.production ?? isProduction(),
    }),
    type: typeForStatus(status),
    code,
  };
}

export function extractOpenAIStreamErrorInfo(
  error: unknown,
  opts: ErrorResponseOptions = {},
): StreamErrorInfo {
  return readStreamError(error, opts, statusToOpenAIType);
}

export function extractAnthropicStreamErrorInfo(
  error: unknown,
  opts: ErrorResponseOptions = {},
): StreamErrorInfo {
  return readStreamError(error, opts, statusToAnthropicType);
}

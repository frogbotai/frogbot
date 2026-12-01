import {
  APICallError,
  InvalidPromptError,
  JSONParseError,
  LoadAPIKeyError,
  NoSuchModelError,
  TooManyEmbeddingValuesForCallError,
  TypeValidationError,
} from '@ai-sdk/provider';
import { RetryError, ToolChoiceViolationError } from 'ai';
import { describe, expect, it } from 'vitest';

import {
  toAnthropicErrorResponse,
  toOpenAIErrorResponse,
  toStatusErrorResponse,
} from '../../../../packages/gateway/src/errors/envelope.js';
import {
  BudgetExceededError,
  ConfigError,
  ModelIdError,
  ModelNotAllowedError,
  ProviderNotConfiguredError,
  RateLimitExceededError,
  UnsupportedModalityError,
} from '../../../../packages/gateway/src/errors/gatewayError.js';

const apiCallError = (overrides: Partial<ConstructorParameters<typeof APICallError>[0]> = {}) =>
  new APICallError({
    message: 'upstream failed',
    url: 'https://api.example.test/v1/x',
    requestBodyValues: {},
    ...overrides,
  });

describe('policy errors', () => {
  it.each([
    [new BudgetExceededError(), 403, 'budget_exceeded'],
    [new ModelNotAllowedError('openai/gpt-6-sol'), 403, 'model_not_allowed'],
    [
      new RateLimitExceededError({ kind: 'rpm', retryAfterSeconds: 10 }),
      429,
      'rate_limit_exceeded',
    ],
  ])('preserves status and code', (error, status, code) => {
    expect(toOpenAIErrorResponse(error)).toMatchObject({ status, body: { error: { code } } });
  });
});

describe('toOpenAIErrorResponse — GatewayError taxonomy', () => {
  it('maps ModelIdError to 400 invalid_request_error with param=model', () => {
    const { body, status } = toOpenAIErrorResponse(new ModelIdError('gpt-4o-mini'));

    expect(status).toBe(400);
    expect(body.error.type).toBe('invalid_request_error');
    expect(body.error.code).toBe('invalid_model_id');
    expect(body.error.param).toBe('model');
    expect(body.error.message).toMatch(/Invalid model id/);
  });

  it('maps ProviderNotConfiguredError to 404 not_found_error with param=model', () => {
    const { body, status } = toOpenAIErrorResponse(new ProviderNotConfiguredError('anthropic'));

    expect(status).toBe(404);
    expect(body.error.type).toBe('not_found_error');
    expect(body.error.code).toBe('provider_not_configured');
    expect(body.error.param).toBe('model');
  });

  it('maps UnsupportedModalityError to 400 invalid_request_error', () => {
    const { body, status } = toOpenAIErrorResponse(
      new UnsupportedModalityError({ provider: 'openai', modality: 'video' }),
    );

    expect(status).toBe(400);
    expect(body.error.type).toBe('invalid_request_error');
    expect(body.error.code).toBe('unsupported_modality');
  });

  it('maps ConfigError to 500 server_error', () => {
    const { body, status } = toOpenAIErrorResponse(new ConfigError(['missing OPENAI_API_KEY']));

    expect(status).toBe(500);
    expect(body.error.type).toBe('server_error');
    expect(body.error.code).toBe('config_invalid');
  });
});

describe('toOpenAIErrorResponse — APICallError status coverage', () => {
  it.each([
    [400, 'invalid_request_error', 'bad_request'],
    [401, 'authentication_error', 'invalid_api_key'],
    [403, 'permission_error', 'permission_denied'],
    [404, 'not_found_error', 'not_found'],
    [408, 'invalid_request_error', 'request_timeout'],
    [409, 'invalid_request_error', 'conflict'],
    [422, 'invalid_request_error', 'unprocessable_entity'],
    [429, 'rate_limit_error', 'rate_limit_exceeded'],
    [500, 'server_error', null],
    [502, 'server_error', 'bad_gateway'],
    [503, 'server_error', 'service_unavailable'],
    [504, 'server_error', 'gateway_timeout'],
  ])('status %d → type=%s code=%s', (statusCode, expectedType, expectedCode) => {
    const { body, status } = toOpenAIErrorResponse(apiCallError({ statusCode }));

    expect(status).toBe(statusCode);
    expect(body.error.type).toBe(expectedType);
    expect(body.error.code).toBe(expectedCode);
  });

  it('defaults to 500 server_error when statusCode is missing', () => {
    const { body, status } = toOpenAIErrorResponse(apiCallError({ statusCode: undefined }));

    expect(status).toBe(500);
    expect(body.error.type).toBe('server_error');
  });

  it.each([200, 204, 302])('maps a non-error upstream status %d to 502', (statusCode) => {
    const err = apiCallError({
      statusCode,
      message: 'Invalid JSON response',
      responseBody: '{"error":{"message":"not really","type":"invalid_request_error"}',
    });

    const openai = toOpenAIErrorResponse(err);
    const anthropic = toAnthropicErrorResponse(err);

    expect(openai.status).toBe(502);
    expect(openai.body.error).toMatchObject({
      message: 'Invalid JSON response',
      type: 'server_error',
      code: 'upstream_invalid_response',
    });
    expect(anthropic.status).toBe(502);
    expect(anthropic.body.error).toMatchObject({
      message: 'Invalid JSON response',
      type: 'api_error',
    });
  });
});

describe('AI SDK tool choice violations', () => {
  it('maps a model that ignored a required tool choice to 502', () => {
    const err = new ToolChoiceViolationError({
      toolChoice: { type: 'tool', toolName: 'get_weather' },
      finishReason: 'stop',
      provider: 'openai',
      modelId: 'gpt-4o-mini',
      content: [],
    });

    const openai = toOpenAIErrorResponse(err);
    const anthropic = toAnthropicErrorResponse(err);

    expect(openai.status).toBe(502);
    expect(openai.body.error).toMatchObject({
      message: "Model response did not contain a call to the required tool 'get_weather'.",
      type: 'server_error',
    });
    expect(anthropic.status).toBe(502);
    expect(anthropic.body.error.type).toBe('api_error');
  });
});

describe('toOpenAIErrorResponse — OpenAI-shaped upstream bodies', () => {
  it('forwards a full OpenAI envelope verbatim', () => {
    const data = {
      error: {
        message: 'Incorrect API key provided: sk-bad.',
        type: 'invalid_request_error',
        code: 'invalid_api_key',
        param: null,
      },
    };

    const err = apiCallError({ statusCode: 401, data, responseBody: JSON.stringify(data) });
    const { body, status } = toOpenAIErrorResponse(err);

    expect(status).toBe(401);
    expect(body).toEqual({
      error: {
        message: 'Incorrect API key provided: sk-bad.',
        type: 'invalid_request_error',
        code: 'invalid_api_key',
        param: null,
      },
    });
  });

  it('preserves upstream param when present', () => {
    const data = {
      error: {
        message: 'invalid value for messages',
        type: 'invalid_request_error',
        code: null,
        param: 'messages',
      },
    };

    const { body } = toOpenAIErrorResponse(apiCallError({ statusCode: 400, data }));

    expect(body.error.param).toBe('messages');
  });

  it('normalizes numeric upstream code to a string (OpenRouter)', () => {
    const data = { error: { message: 'Resource exhausted', code: 429 } };
    const { body, status } = toOpenAIErrorResponse(apiCallError({ statusCode: 429, data }));

    expect(status).toBe(429);
    expect(body.error.code).toBe('429');
    expect(body.error.type).toBe('rate_limit_error');
  });

  it('falls back to status-derived type when upstream type is unrecognized', () => {
    const data = { error: { message: 'oops', type: 'completely_unknown_type' } };
    const { body } = toOpenAIErrorResponse(apiCallError({ statusCode: 500, data }));

    expect(body.error.type).toBe('server_error');
  });

  it('accepts a stringified responseBody when data is not set', () => {
    const responseBody = JSON.stringify({
      error: { message: 'rate limited', type: 'rate_limit_error', code: 'rate_limit_exceeded' },
    });

    const { body, status } = toOpenAIErrorResponse(apiCallError({ statusCode: 429, responseBody }));

    expect(status).toBe(429);
    expect(body.error.message).toBe('rate limited');
    expect(body.error.code).toBe('rate_limit_exceeded');
  });

  it('unwraps double-encoded OpenRouter error.message envelope', () => {
    const inner = JSON.stringify({
      error: {
        code: 429,
        message: 'Resource has been exhausted (e.g. check quota).',
        status: 'RESOURCE_EXHAUSTED',
      },
    });

    const data = { error: { message: inner, code: 429 } };
    const { body, status } = toOpenAIErrorResponse(apiCallError({ statusCode: 429, data }));

    expect(status).toBe(429);
    expect(body.error.message).toBe('Resource has been exhausted (e.g. check quota).');
    expect(body.error.code).toBe('429');
  });

  it('normalizes image content policy refusals to the canonical OpenAI code', () => {
    const data = {
      error: { message: 'Request blocked by the safety policy.', code: 'safety_blocked' },
    };

    const { body, status } = toOpenAIErrorResponse(apiCallError({ statusCode: 400, data }));

    expect(status).toBe(400);
    expect(body.error.type).toBe('invalid_request_error');
    expect(body.error.code).toBe('content_policy_violation');
  });
});

describe('toOpenAIErrorResponse — HTML body from upstream proxy/gateway', () => {
  it('substitutes friendly 401 message when body is HTML', () => {
    const html = '<!doctype html><html><body><h1>401 Unauthorized</h1></body></html>';
    const { body, status } = toOpenAIErrorResponse(
      apiCallError({ statusCode: 401, responseBody: html }),
    );

    expect(status).toBe(401);
    expect(body.error.type).toBe('authentication_error');
    expect(body.error.message).toMatch(/blocked by a gateway or proxy/);
    expect(body.error.message).not.toMatch(/<html/);
  });

  it('substitutes friendly 403 message when body is HTML', () => {
    const html = '<html><body>Forbidden</body></html>';
    const { body, status } = toOpenAIErrorResponse(
      apiCallError({ statusCode: 403, responseBody: html }),
    );

    expect(status).toBe(403);
    expect(body.error.message).toMatch(/blocked by a gateway or proxy/);
  });

  it('uses a generic friendly message for other statuses with HTML bodies', () => {
    const { body, status } = toOpenAIErrorResponse(
      apiCallError({ statusCode: 502, responseBody: '<html>bad gateway page</html>' }),
    );

    expect(status).toBe(502);
    expect(body.error.message).toMatch(/HTML response/);
  });
});

describe('toOpenAIErrorResponse — empty / malformed bodies', () => {
  it('uses err.message when responseBody is missing', () => {
    const { body } = toOpenAIErrorResponse(
      apiCallError({ message: 'upstream timed out', statusCode: 504 }),
    );

    expect(body.error.message).toBe('upstream timed out');
  });

  it('falls back to the HTTP reason phrase when message AND body are empty', () => {
    const err = apiCallError({ message: '', statusCode: 502, responseBody: '' });
    const { body } = toOpenAIErrorResponse(err);

    expect(body.error.message).toBe('Bad Gateway');
  });

  it('falls back to the body when message is empty but body is plain text', () => {
    const { body } = toOpenAIErrorResponse(
      apiCallError({ message: '', statusCode: 500, responseBody: 'something exploded' }),
    );

    expect(body.error.message).toBe('something exploded');
  });

  it('handles non-JSON body without throwing', () => {
    const { body, status } = toOpenAIErrorResponse(
      apiCallError({ statusCode: 502, responseBody: 'not json at all' }),
    );

    expect(status).toBe(502);
    expect(body.error.type).toBe('server_error');
  });
});

describe('toOpenAIErrorResponse — context overflow normalization', () => {
  it('normalizes OpenAI context_length_exceeded body to canonical envelope', () => {
    const data = {
      error: {
        message: "This model's maximum context length is 8192 tokens. Your request used 10000.",
        type: 'invalid_request_error',
        code: 'context_length_exceeded',
        param: null,
      },
    };

    const { body, status } = toOpenAIErrorResponse(apiCallError({ statusCode: 400, data }));

    expect(status).toBe(400);
    expect(body.error.code).toBe('context_length_exceeded');
    expect(body.error.type).toBe('invalid_request_error');
    expect(body.error.param).toBe('messages');
  });

  it('normalizes Anthropic "prompt is too long" message', () => {
    const { body, status } = toOpenAIErrorResponse(
      apiCallError({
        statusCode: 400,
        message: 'prompt is too long: 250000 tokens > 200000 maximum',
      }),
    );

    expect(status).toBe(400);
    expect(body.error.code).toBe('context_length_exceeded');
    expect(body.error.message).toMatch(/prompt is too long/);
  });

  it('normalizes 413 Request Entity Too Large to context overflow', () => {
    const { body, status } = toOpenAIErrorResponse(
      apiCallError({ statusCode: 413, message: 'Payload Too Large' }),
    );

    expect(status).toBe(400);
    expect(body.error.code).toBe('context_length_exceeded');
  });

  it('normalizes Gemini "input token count exceeds the maximum"', () => {
    const { body } = toOpenAIErrorResponse(
      apiCallError({
        statusCode: 400,
        message: 'input token count of 50000 exceeds the maximum of 32000',
      }),
    );

    expect(body.error.code).toBe('context_length_exceeded');
  });

  it('normalizes Mistral empty-body 413', () => {
    const { body, status } = toOpenAIErrorResponse(
      apiCallError({ statusCode: 413, message: '413 (no body)' }),
    );

    expect(status).toBe(400);
    expect(body.error.code).toBe('context_length_exceeded');
  });
});

describe('toOpenAIErrorResponse — AI SDK error subclasses', () => {
  it('maps NoSuchModelError to 404 model_not_found', () => {
    const err = new NoSuchModelError({ modelId: 'gpt-99', modelType: 'languageModel' });
    const { body, status } = toOpenAIErrorResponse(err);

    expect(status).toBe(404);
    expect(body.error.code).toBe('model_not_found');
    expect(body.error.param).toBe('model');
  });

  it('maps InvalidPromptError to 400 invalid_prompt', () => {
    const err = new InvalidPromptError({ prompt: {}, message: 'no messages' });
    const { body, status } = toOpenAIErrorResponse(err);

    expect(status).toBe(400);
    expect(body.error.code).toBe('invalid_prompt');
    expect(body.error.type).toBe('invalid_request_error');
  });

  it('maps TooManyEmbeddingValuesForCallError to 400 invalid request', () => {
    const err = new TooManyEmbeddingValuesForCallError({
      provider: 'openai',
      modelId: 'text-embedding-3-small',
      maxEmbeddingsPerCall: 2,
      values: ['a', 'b', 'c'],
    });

    const { body, status } = toOpenAIErrorResponse(err);

    expect(status).toBe(400);
    expect(body.error.type).toBe('invalid_request_error');
    expect(body.error.code).toBe('too_many_embedding_values');
    expect(body.error.param).toBe('input');
  });

  it('maps LoadAPIKeyError to 500 missing_api_key', () => {
    const err = new LoadAPIKeyError({ message: 'OPENAI_API_KEY is not set' });
    const { body, status } = toOpenAIErrorResponse(err);

    expect(status).toBe(500);
    expect(body.error.code).toBe('missing_api_key');
    expect(body.error.type).toBe('server_error');
  });

  it('maps JSONParseError to 502 upstream_invalid_response', () => {
    const err = new JSONParseError({ text: '{not json', cause: new Error('parse fail') });
    const { body, status } = toOpenAIErrorResponse(err);

    expect(status).toBe(502);
    expect(body.error.code).toBe('upstream_invalid_response');
    expect(body.error.message).toMatch(/could not parse/);
  });

  it('maps TypeValidationError to 502 upstream_invalid_response', () => {
    const err = new TypeValidationError({ value: { wrong: true }, cause: new Error('bad shape') });
    const { body, status } = toOpenAIErrorResponse(err);

    expect(status).toBe(502);
    expect(body.error.code).toBe('upstream_invalid_response');
  });
});

describe('toOpenAIErrorResponse — unknown throws', () => {
  it('handles plain Error', () => {
    const { body, status } = toOpenAIErrorResponse(new Error('boom'));

    expect(status).toBe(500);
    expect(body.error.message).toBe('boom');
    expect(body.error.type).toBe('server_error');
  });

  it('handles string throws', () => {
    const { body, status } = toOpenAIErrorResponse('oops');

    expect(status).toBe(500);
    expect(body.error.message).toBe('Internal server error');
  });

  it('handles number throws', () => {
    const { body, status } = toOpenAIErrorResponse(42);

    expect(status).toBe(500);
    expect(body.error.message).toBe('Internal server error');
  });

  it('handles undefined / null throws', () => {
    expect(toOpenAIErrorResponse(undefined).status).toBe(500);
    expect(toOpenAIErrorResponse(null).status).toBe(500);
  });

  it('handles Error with empty message', () => {
    const { body } = toOpenAIErrorResponse(new Error(''));

    expect(body.error.message).toBe('Internal server error');
  });
});

describe('toOpenAIErrorResponse — RetryError unwrapping', () => {
  it('unwraps a RetryError wrapping a 429 APICallError to 429 rate_limit_error with the wrapped message', () => {
    const wrapped = apiCallError({
      statusCode: 429,
      message: 'Rate limit exceeded',
      responseHeaders: { 'retry-after': '30' },
      responseBody: JSON.stringify({ error: { message: 'Rate limit exceeded' } }),
    });

    const retryError = new RetryError({
      message: 'Failed after 3 attempts. Last error: Rate limit exceeded',
      reason: 'maxRetriesExceeded',
      errors: [wrapped, wrapped, wrapped],
    });

    const { body, status } = toOpenAIErrorResponse(retryError);

    expect(status).toBe(429);
    expect(body.error.type).toBe('rate_limit_error');
    expect(body.error.message).toBe('Rate limit exceeded');
  });

  it('unwraps a RetryError wrapping a 500 APICallError to 500 server_error', () => {
    const wrapped = apiCallError({ statusCode: 500, message: 'Internal upstream failure' });
    const retryError = new RetryError({
      message: 'Failed after 3 attempts. Last error: Internal upstream failure',
      reason: 'maxRetriesExceeded',
      errors: [wrapped, wrapped, wrapped],
    });

    const { body, status } = toOpenAIErrorResponse(retryError);

    expect(status).toBe(500);
    expect(body.error.type).toBe('server_error');
  });

  it('falls back to 502 server_error when the RetryError does not wrap an APICallError', () => {
    const retryError = new RetryError({
      message: 'Failed after 3 attempts with non-retryable error: boom',
      reason: 'errorNotRetryable',
      errors: [new Error('boom'), new Error('boom')],
    });

    const { body, status } = toOpenAIErrorResponse(retryError);

    expect(status).toBe(502);
    expect(body.error.type).toBe('server_error');
    expect(body.error.message).toBe(retryError.message);
  });
});

describe('toAnthropicErrorResponse — RetryError unwrapping', () => {
  it('unwraps a RetryError wrapping a 429 APICallError to 429 rate_limit_error with the wrapped message', () => {
    const wrapped = apiCallError({
      statusCode: 429,
      message: 'Rate limit exceeded',
      responseHeaders: { 'retry-after': '30' },
      responseBody: JSON.stringify({ error: { message: 'Rate limit exceeded' } }),
    });

    const retryError = new RetryError({
      message: 'Failed after 3 attempts. Last error: Rate limit exceeded',
      reason: 'maxRetriesExceeded',
      errors: [wrapped, wrapped, wrapped],
    });

    const { body, status } = toAnthropicErrorResponse(retryError);

    expect(status).toBe(429);
    expect(body.error.type).toBe('rate_limit_error');
    expect(body.error.message).toBe('Rate limit exceeded');
  });

  it('unwraps a RetryError wrapping a 500 APICallError to 500 api_error', () => {
    const wrapped = apiCallError({ statusCode: 500, message: 'Internal upstream failure' });
    const retryError = new RetryError({
      message: 'Failed after 3 attempts. Last error: Internal upstream failure',
      reason: 'maxRetriesExceeded',
      errors: [wrapped, wrapped, wrapped],
    });

    const { body, status } = toAnthropicErrorResponse(retryError);

    expect(status).toBe(500);
    expect(body.error.type).toBe('api_error');
  });

  it('falls back to 502 api_error when the RetryError does not wrap an APICallError', () => {
    const retryError = new RetryError({
      message: 'Failed after 3 attempts with non-retryable error: boom',
      reason: 'errorNotRetryable',
      errors: [new Error('boom'), new Error('boom')],
    });

    const { body, status } = toAnthropicErrorResponse(retryError);

    expect(status).toBe(502);
    expect(body.error.type).toBe('api_error');
    expect(body.error.message).toBe(retryError.message);
  });
});

describe('toStatusErrorResponse', () => {
  it.each([
    [401, 'authentication_error', 'invalid_api_key', 'authentication_error'],
    [403, 'permission_error', 'permission_denied', 'permission_error'],
    [404, 'not_found_error', 'not_found', 'not_found_error'],
    [429, 'rate_limit_error', 'rate_limit_exceeded', 'rate_limit_error'],
    [500, 'server_error', null, 'api_error'],
  ] as const)(
    'maps %i to the gateway types and codes',
    (status, openAIType, code, anthropicType) => {
      expect(toStatusErrorResponse('openai', { status, message: 'Nope' })).toEqual({
        body: { error: { message: 'Nope', type: openAIType, code, param: null } },
        status,
      });
      expect(toStatusErrorResponse('anthropic', { status, message: 'Nope' })).toEqual({
        body: { type: 'error', error: { type: anthropicType, message: 'Nope', param: null } },
        status,
      });
    },
  );

  it('keeps an explicit code and param', () => {
    const error = { status: 400, message: 'Bad', code: 'invalid_request_body', param: 'model' };

    expect(toStatusErrorResponse('openai', error)).toEqual({
      body: {
        error: {
          message: 'Bad',
          type: 'invalid_request_error',
          code: 'invalid_request_body',
          param: 'model',
        },
      },
      status: 400,
    });
    expect(toStatusErrorResponse('anthropic', error)).toEqual({
      body: {
        type: 'error',
        error: { type: 'invalid_request_error', message: 'Bad', param: 'model' },
      },
      status: 400,
    });
  });

  it('masks a 500 message in production', () => {
    const error = { status: 500, message: 'secret detail' };
    const opts = { production: true, requestId: 'req_1' };

    expect(toStatusErrorResponse('openai', error, opts).body.error.message).toBe(
      'Internal server error (request_id: req_1).',
    );
    expect(toStatusErrorResponse('anthropic', error, opts).body).toEqual({
      type: 'error',
      error: {
        type: 'api_error',
        message: 'Internal server error (request_id: req_1).',
        param: null,
      },
      request_id: 'req_1',
    });
  });
});

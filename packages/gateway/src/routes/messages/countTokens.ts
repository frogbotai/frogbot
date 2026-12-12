import { Hono } from 'hono';
import { z } from 'zod';

import { isClientAbort } from '../../errors/clientAbort.js';
import { toAnthropicErrorResponse, toContentfulStatus } from '../../errors/envelope.js';
import { RequestValidationError } from '../../errors/gatewayError.js';
import { headersForError } from '../../errors/normalizeAiSdkError.js';
import { type GatewayEnv, runHooks } from '../../hooks.js';
import { resolveLogger, serializeError } from '../../observability/logger.js';
import { CountTokensError } from '../../providers/countTokens.js';
import { resolveModelAlias } from '../../providers/modelAlias.js';
import { resolveProvider } from '../../providers/registry.js';
import { formatZodPath } from '../../shared/formatZodPath.js';
import { parseJsonBody } from '../../utils/parseJsonBody.js';
import { ensureRequestId } from '../../utils/requestId.js';
import type { MessagesRouteContext } from './handler.js';
import { messagesRequestSchema } from './schema.js';

const countTokensRequestSchema = messagesRequestSchema.extend({
  max_tokens: z.number().int().positive('max_tokens must be a positive integer').nullish(),
});

/** Header set when the count is an estimate rather than the provider's own count. */
export const TOKEN_COUNT_HEADER = 'x-frogbot-token-count';

function parseCountTokensRequest(body: unknown) {
  const result = countTokensRequestSchema.safeParse(body);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new RequestValidationError({ message: first.message, param: formatZodPath(first.path) });
  }

  return result.data;
}

/**
 * About four characters per token over the prompt's text and JSON. Base64 media is left out,
 * so an image doesn't count as hundreds of thousands of tokens.
 */
export function estimateInputTokens(body: Record<string, unknown>): number {
  const prompt = { system: body.system, messages: body.messages, tools: body.tools };
  const json = JSON.stringify(prompt, function (this: unknown, key, value: unknown) {
    const holder = this as { type?: unknown } | null;

    return key === 'data' && holder?.type === 'base64' ? undefined : value;
  });

  return Math.ceil(json.length / 4);
}

function isCallerError(error: unknown): boolean {
  if (error instanceof CountTokensError) return false;

  const status = (error as { status?: unknown } | null)?.status;

  return typeof status === 'number' && status >= 400 && status < 500;
}

/**
 * `POST /messages/count_tokens`: the provider's own count where it has one, else an estimate
 * flagged by {@link TOKEN_COUNT_HEADER}. Runs `beforeOperation` hooks only, so auth and rate
 * limits apply but no usage row or cost is written. A 4xx raised before the count goes upstream,
 * such as a `CallCredentialError`, answers as it would on `/v1/messages`; only a failed counter or
 * upstream falls back to the estimate.
 */
export function countTokensRoute(ctx: MessagesRouteContext) {
  const app = new Hono();
  const logger = resolveLogger(ctx.logger);

  app.post('/messages/count_tokens', async (c) => {
    const requestId = ensureRequestId(c.req.raw);
    const context = (c.env as GatewayEnv['Bindings'])?.context ?? {};

    await runHooks(ctx.hooks?.beforeOperation, {
      phase: 'beforeOperation',
      operation: 'messages',
      requestId,
      startedAt: Date.now(),
      context,
      otel: {},
      request: c.req.raw,
    });

    const body = parseCountTokensRequest(await parseJsonBody(c, ctx.maxBodyBytes));
    const modelId = resolveModelAlias({
      model: body.model,
      aliases: ctx.aliases,
      registry: ctx.registry,
    });

    const resolved = resolveProvider({
      modelId,
      operation: 'chat.completions',
      providers: ctx.registry,
      models: ctx.models,
      allowlists: ctx.allowlists,
      call: { context, via: 'http' },
    });

    const counter = resolved.instance.countTokens;
    if (counter) {
      try {
        const inputTokens = await counter({
          modelId: resolved.modelName,
          body,
          headers: c.req.raw.headers,
          signal: c.req.raw.signal,
        });

        return c.json({ input_tokens: inputTokens });
      } catch (error) {
        if (isClientAbort(error, c.req.raw.signal) || isCallerError(error)) throw error;

        logger.warn(
          { requestId, model: modelId, error: serializeError(error) },
          'count-tokens-fallback-to-estimate',
        );
      }
    }

    c.header(TOKEN_COUNT_HEADER, 'estimate');

    return c.json({ input_tokens: estimateInputTokens(body) });
  });

  app.onError((err, c) => {
    if (isClientAbort(err, c.req.raw.signal)) {
      return new Response(null, { status: 499 });
    }

    const requestId = ensureRequestId(c.req.raw);
    c.header('x-request-id', requestId);
    const { body, status } = toAnthropicErrorResponse(err, { requestId });

    for (const [k, v] of Object.entries(headersForError(err, status))) {
      c.header(k, v);
    }

    return c.json(body, toContentfulStatus(status));
  });

  return app;
}

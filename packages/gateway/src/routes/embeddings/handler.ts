import type { Attributes } from '@opentelemetry/api';
import { embed, embedMany } from 'ai';
import { Hono } from 'hono';

import { isClientAbort } from '../../errors/clientAbort.js';
import { toContentfulStatus, toOpenAIErrorResponse } from '../../errors/envelope.js';
import { headersForError } from '../../errors/normalizeAiSdkError.js';
import {
  type GatewayEnv,
  type HookPhase,
  type Hooks,
  type HookUsage,
  type OperationBase,
  runHooks,
} from '../../hooks.js';
import { type GatewayLogger, resolveLogger } from '../../observability/logger.js';
import { getProviderHooks, mergeHooks } from '../../providers/middleware.js';
import { resolveModelAlias } from '../../providers/modelAlias.js';
import {
  type ProviderModelPolicy,
  type ProviderRegistry,
  resolveProvider,
} from '../../providers/registry.js';
import { createUpstreamSignal } from '../../shared/upstreamTimeout.js';
import { prepareForwardHeaders } from '../../utils/headers.js';
import { parseJsonBody } from '../../utils/parseJsonBody.js';
import { ensureRequestId } from '../../utils/requestId.js';
import { GATEWAY_PACKAGE_VERSION } from '../../version.js';
import { parseEmbeddingsRequest } from './schema.js';
import { toEmbedParams, toOpenAIEmbeddingsResponse } from './translators/index.js';

export type EmbeddingsRouteContext = ProviderModelPolicy & {
  registry: ProviderRegistry;
  hooks?: Hooks;
  /** Host logger; defaults to the console logger. */
  logger?: GatewayLogger;
  maxBodyBytes?: number;
  upstreamTimeoutMs?: number;
};

const operation = 'embeddings' as const;

export function embeddingsRoute(ctx: EmbeddingsRouteContext) {
  const app = new Hono();
  const logger = resolveLogger(ctx.logger);

  app.post('/embeddings', async (c) => {
    const requestId = ensureRequestId(c.req.raw);
    const context = (c.env as GatewayEnv['Bindings'])?.context ?? {};
    const otel: Attributes = {};
    const startedAt = Date.now();

    let base: OperationBase<typeof operation> | undefined;
    let phase: HookPhase = 'beforeOperation';
    let finishReason: string | undefined;
    let usage: HookUsage | undefined;
    let operationError: unknown;
    let hooks: Hooks = ctx.hooks ?? {};

    try {
      await runHooks(hooks.beforeOperation, {
        phase,
        operation,
        requestId,
        startedAt,
        context,
        otel,
        request: c.req.raw,
      });

      const body = parseEmbeddingsRequest(await parseJsonBody(c, ctx.maxBodyBytes));
      const modelId = resolveModelAlias({
        model: body.model,
        aliases: ctx.aliases,
        registry: ctx.registry,
      });

      const resolved = resolveProvider({
        modelId,
        operation,
        providers: ctx.registry,
        models: ctx.models,
        allowlists: ctx.allowlists,
        call: { context, via: 'http' },
      });

      const model = resolved.instance.embeddingModel(resolved.modelName);
      hooks = mergeHooks(getProviderHooks(resolved.providerName), ctx.hooks ?? {});

      base = {
        operation,
        requestId,
        startedAt,
        context,
        otel,
        model: modelId,
        provider: resolved.providerName,
      };

      phase = 'beforeUpstream';

      const { values, providerOptions } = toEmbedParams(body);
      const headers = prepareForwardHeaders(c.req.raw.headers, {
        userAgent: `@frogbotai/gateway/${GATEWAY_PACKAGE_VERSION}`,
      });

      await runHooks(hooks.beforeUpstream, {
        ...base,
        phase,
        headers,
        providerOptions,
      });

      const baseOptions = {
        model,
        providerOptions,
        abortSignal: createUpstreamSignal(c.req.raw.signal, ctx.upstreamTimeoutMs).signal,
        headers: Object.fromEntries(headers),
      };

      phase = 'upstream';
      const result =
        values.length === 1
          ? await embed({ ...baseOptions, value: values[0] as string })
          : await embedMany({ ...baseOptions, values: values as string[] });

      const embeddings = 'embedding' in result ? [result.embedding] : result.embeddings;
      const upstreamResponses = 'embedding' in result ? [result.response] : result.responses;
      const inputTokens = Number.isFinite(result.usage.tokens) ? result.usage.tokens : 0;

      usage = {
        inputTokens,
        outputTokens: 0,
        totalTokens: inputTokens,
      };

      phase = 'afterUpstream';

      await runHooks(
        hooks.afterUpstream,
        { ...base, phase, finishReason, usage, response: upstreamResponses },
        { isolate: true, logger },
      );

      const response = toOpenAIEmbeddingsResponse({
        embeddings,
        model: body.model,
        promptTokens: inputTokens,
        encodingFormat: body.encoding_format,
      });

      return c.json(response);
    } catch (err) {
      operationError = err;
      if (base) {
        await runHooks(
          hooks.afterError,
          { ...base, phase: 'afterError', failedPhase: phase, error: err },
          { isolate: true, logger },
        );
      }

      throw err;
    } finally {
      if (base) {
        await runHooks(
          hooks.afterOperation,
          {
            ...base,
            phase: 'afterOperation',
            finishReason,
            usage,
            durationMs: Date.now() - startedAt,
            error: operationError,
          },
          { isolate: true, logger },
        );
      }
    }
  });

  app.onError((err, c) => {
    if (isClientAbort(err, c.req.raw.signal)) {
      return new Response(null, { status: 499 });
    }

    const requestId = ensureRequestId(c.req.raw);
    c.header('x-request-id', requestId);
    const { body, status } = toOpenAIErrorResponse(err, { requestId });

    for (const [k, v] of Object.entries(headersForError(err, status))) {
      c.header(k, v);
    }

    return c.json(body, toContentfulStatus(status));
  });

  return app;
}

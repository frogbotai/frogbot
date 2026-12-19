import type { Tracer } from '@opentelemetry/api';
import { Hono } from 'hono';

import { isClientAbort } from './errors/clientAbort.js';
import { toContentfulStatus, toOpenAIErrorResponse } from './errors/envelope.js';
import { NotFoundError } from './errors/gatewayError.js';
import { headersForError } from './errors/normalizeAiSdkError.js';
import type { Hooks } from './hooks.js';
import { createAiSdkTelemetry } from './observability/aiSdkTelemetry.js';
import { createGenAiHooks } from './observability/genAi.js';
import {
  createAiSdkWarningLogger,
  createLoggingHooks,
  type GatewayLogger,
  logGatewayError,
  type LoggerOptions,
  resolveLogger,
} from './observability/logger.js';
import type { SignalLevelInput } from './observability/signalLevel.js';
import { createTracingHooks, type TracingOptions } from './observability/tracing.js';
import type { ModelCatalog } from './providers/catalog.js';
import { mergeHooks } from './providers/middleware.js';
import type { ModelAliases } from './providers/modelAlias.js';
import type { ProviderModelAllowlists, ProviderRegistry } from './providers/registry.js';
import { chatCompletionsRoute } from './routes/chatCompletions/handler.js';
import { embeddingsRoute } from './routes/embeddings/handler.js';
import { evaluateRoute } from './routes/evaluate/handler.js';
import { imagesRoute } from './routes/images/handler.js';
import { countTokensRoute } from './routes/messages/countTokens.js';
import { messagesRoute } from './routes/messages/handler.js';
import { modelsRoute } from './routes/models/handler.js';
import { rerankRoute } from './routes/rerank/handler.js';
import { responsesRoute } from './routes/responses/handler.js';
import { speechRoute } from './routes/speech/handler.js';
import { transcriptionsRoute } from './routes/transcriptions/handler.js';
import { videosRoute } from './routes/videos/handler.js';
import { ensureRequestId } from './utils/requestId.js';
import { GATEWAY_PACKAGE_VERSION } from './version.js';

/** A single selectively-mountable route: a WinterCG fetch handler for one endpoint. */
export type GatewayRoute = {
  handler: (request: Request) => Response | Promise<Response>;
};

/** Map of HTTP path → route handler, keyed to match the endpoint's bare path. */
export type GatewayRoutes = {
  '/chat/completions': GatewayRoute;
  '/embeddings': GatewayRoute;
  '/evaluate': GatewayRoute;
  '/images/generations': GatewayRoute;
  '/messages': GatewayRoute;
  '/messages/count_tokens': GatewayRoute;
  '/models': GatewayRoute;
  '/rerank': GatewayRoute;
  '/responses': GatewayRoute;
  '/audio/speech': GatewayRoute;
  '/audio/transcriptions': GatewayRoute;
  '/videos/generations': GatewayRoute;
};

const routesByApp = new WeakMap<Hono, GatewayRoutes>();

/** Retrieve the per-route handler map for an app built by {@link createApp}. */
export const getRoutes = (app: Hono): GatewayRoutes | undefined => routesByApp.get(app);

export type AppContext = {
  registry: ProviderRegistry;
  /** Model catalog served by `GET /v1/models`. */
  catalog?: ModelCatalog;
  allowlists?: ProviderModelAllowlists;
  /** Client model names mapped to `provider/model` IDs on every model route. */
  aliases?: ModelAliases;
  /** Prefix routes are also served under, in addition to bare paths (default `/v1`). `''` disables the prefixed mount. */
  basePath?: string;
  hooks?: Hooks;
  maxBodyBytes?: number;
  upstreamTimeoutMs?: number;
  tracing?: Omit<TracingOptions, 'logger' | 'tracer'>;
  tracer?: Tracer;
  logger?: GatewayLogger | LoggerOptions;
  signalLevel?: SignalLevelInput;
};

const normalizeBasePath = (basePath: string | undefined): string => {
  const trimmed = (basePath ?? '/v1').replace(/\/+$/, '');
  if (trimmed === '') {
    return '';
  }

  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
};

export function createApp(ctx: AppContext) {
  const app = new Hono();
  const signalLevel = ctx.tracing?.signalLevel ?? ctx.signalLevel;
  const logger = resolveLogger(ctx.logger);
  const tracingHooks = createTracingHooks({
    endpoint: ctx.tracing?.endpoint,
    signalLevel,
    tracer: ctx.tracer,
    logger,
  });

  const loggingHooks = createLoggingHooks(logger);
  const genAiHooks = createGenAiHooks(signalLevel, logger);
  const hooks = mergeHooks(tracingHooks, loggingHooks, genAiHooks, ctx.hooks ?? {});
  const telemetry = createAiSdkTelemetry({ tracer: ctx.tracer, signalLevel });

  if (
    typeof (globalThis as { AI_SDK_LOG_WARNINGS?: unknown }).AI_SDK_LOG_WARNINGS === 'undefined'
  ) {
    (globalThis as { AI_SDK_LOG_WARNINGS?: unknown }).AI_SDK_LOG_WARNINGS =
      createAiSdkWarningLogger(logger);
  }

  app.use('*', async (c, next) => {
    const requestId = ensureRequestId(c.req.raw);
    c.header('x-request-id', requestId);
    await next();
    const status = c.res.status;
    if (c.error && status >= 400 && status !== 499) {
      logGatewayError(logger, {
        requestId,
        status,
        path: c.req.path,
        error: c.error,
      });
    }
  });

  const routeCtx = {
    registry: ctx.registry,
    models: ctx.catalog,
    allowlists: ctx.allowlists,
    aliases: ctx.aliases,
    hooks,
    logger,
    maxBodyBytes: ctx.maxBodyBytes,
    upstreamTimeoutMs: ctx.upstreamTimeoutMs,
  };

  const routeApps = {
    '/chat/completions': chatCompletionsRoute({ ...routeCtx, telemetry }),
    '/embeddings': embeddingsRoute(routeCtx),
    '/evaluate': evaluateRoute(routeCtx),
    '/images/generations': imagesRoute(routeCtx),
    '/messages': messagesRoute({ ...routeCtx, telemetry }),
    '/messages/count_tokens': countTokensRoute(routeCtx),
    '/models': modelsRoute({
      registry: ctx.registry,
      catalog: ctx.catalog,
      allowlists: ctx.allowlists,
    }),
    '/rerank': rerankRoute(routeCtx),
    '/responses': responsesRoute({ ...routeCtx, telemetry }),
    '/audio/speech': speechRoute(routeCtx),
    '/audio/transcriptions': transcriptionsRoute(routeCtx),
    '/videos/generations': videosRoute(routeCtx),
  } as const;

  const basePath = normalizeBasePath(ctx.basePath);
  const routes = {} as GatewayRoutes;

  for (const path of Object.keys(routeApps) as (keyof typeof routeApps)[]) {
    const route = routeApps[path];
    app.route('/', route);
    if (basePath) {
      app.route(basePath, route);
    }

    routes[path] = { handler: (request: Request) => route.fetch(request) };
  }

  routesByApp.set(app, routes);

  const healthResponse = {
    version: GATEWAY_PACKAGE_VERSION,
    providers: Object.keys(ctx.registry).filter(
      (k) => ctx.registry[k as keyof ProviderRegistry] != null,
    ),
    modalities: ['chat', 'embeddings', 'images', 'audio', 'video', 'rerank', 'evaluate'],
  };

  app.get('/health', (c) => c.json(healthResponse, 200));
  if (basePath) {
    app.get(`${basePath}/health`, (c) => c.json(healthResponse, 200));
  }

  app.onError((err, c) => {
    if (isClientAbort(err, c.req.raw.signal)) {
      return new Response(null, { status: 499 });
    }

    const requestId = ensureRequestId(c.req.raw);
    c.header('x-request-id', requestId);
    const { body, status } = toOpenAIErrorResponse(err, { requestId });
    const headers = headersForError(err, status);

    for (const [k, v] of Object.entries(headers)) {
      c.header(k, v);
    }

    return c.json(body, toContentfulStatus(status));
  });

  app.notFound((c) => {
    const requestId = ensureRequestId(c.req.raw);
    c.header('x-request-id', requestId);
    const { body, status } = toOpenAIErrorResponse(new NotFoundError(), {
      requestId,
    });

    const headers = headersForError(undefined, status);

    for (const [k, v] of Object.entries(headers)) {
      c.header(k, v);
    }

    return c.json(body, toContentfulStatus(status));
  });

  return app;
}

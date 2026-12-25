import {
  context,
  type Exception,
  type Span,
  SpanStatusCode,
  trace,
  type Tracer,
} from '@opentelemetry/api';

import type {
  AfterErrorHookArgs,
  AfterOperationHookArgs,
  AfterUpstreamHookArgs,
  BeforeUpstreamHookArgs,
  Hooks,
} from '../hooks.js';
import { isProduction } from '../shared/runtimeDetection.js';
import {
  includesSignalLevel,
  resolveSignalLevels,
  signalLevelFromBody,
  type SignalLevelInput,
  traceOverrideKey,
} from './signalLevel.js';

export type TracingOptions = {
  signalLevel?: SignalLevelInput;
  tracer?: Tracer;
};

export function createTracingHooks(options: TracingOptions = {}): Hooks {
  const baseLevels = resolveSignalLevels(options.signalLevel);
  const baseAllOff = Object.values(baseLevels).every((level) => level === 'off');
  const spans = new Map<string, Span>();
  const tracer = options.tracer ?? trace.getTracer('@frogbotai/gateway');

  return {
    beforeOperation: [
      async (args) => {
        args.context[traceOverrideKey] = baseAllOff
          ? 'off'
          : signalLevelFromBody(await jsonBody(args.request));
      },
    ],
    beforeUpstream: [
      (args) => {
        const levels = resolveSignalLevels(
          args.context[traceOverrideKey] as SignalLevelInput,
          baseLevels,
        );

        if (!includesSignalLevel(levels.frogbot, 'required')) return;

        const span = tracer.startSpan(`gateway.${args.operation}`, {
          attributes: baseAttributes(args),
        });

        spans.set(args.requestId, span);
        args.context[otelContextKey] = trace.setSpan(context.active(), span);
      },
    ],
    afterUpstream: [
      (args: AfterUpstreamHookArgs) => {
        const span = spans.get(args.requestId);

        for (const warning of args.warnings ?? []) {
          span?.addEvent('ai.sdk.warning', { warning: JSON.stringify(warning) });
        }
      },
    ],
    afterError: [
      (args: AfterErrorHookArgs) => {
        const span = spans.get(args.requestId);

        span?.recordException(sanitizeForTelemetry(args.error));
        span?.setStatus({ code: SpanStatusCode.ERROR });
      },
    ],
    afterOperation: [
      (args: AfterOperationHookArgs) => {
        const span = spans.get(args.requestId);

        span?.setAttributes({
          ...args.otel,
          'frogbot.duration_ms': args.durationMs,
          'gen_ai.response.finish_reasons': args.finishReason ?? '',
        });

        span?.end();
        spans.delete(args.requestId);
      },
    ],
  };
}

/** Context key where `beforeUpstream` stashes the OTel `Context` carrying the gateway span, for handlers to activate around the upstream AI SDK call. */
export const otelContextKey = 'frogbot.gateway.otelContext';

function sanitizeForTelemetry(error: unknown): Exception {
  if (!isProduction()) {
    return error instanceof Error ? error : String(error);
  }

  return { name: error instanceof Error ? error.name : 'Error' };
}

function baseAttributes(args: BeforeUpstreamHookArgs) {
  return {
    'frogbot.request_id': args.requestId,
    'frogbot.operation': args.operation,
    'gen_ai.operation.name': args.operation,
    'gen_ai.request.model': args.model,
    'gen_ai.system': args.provider,
  };
}

async function jsonBody(request: Request | undefined): Promise<unknown> {
  if (!request?.headers.get('content-type')?.includes('application/json')) return undefined;

  try {
    return await request.clone().json();
  } catch {
    return undefined;
  }
}

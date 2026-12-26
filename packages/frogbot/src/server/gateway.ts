import { type Gateway, resolveModelAlias } from '@frogbotai/gateway';
import {
  isGatewayError,
  type StatusError,
  toAnthropicErrorResponse,
  toOpenAIErrorResponse,
  toStatusErrorResponse,
} from '@frogbotai/gateway/errors';
import { executeAuthStrategies } from 'payload';

import { canUseAIModel, enforceAIAccess } from '../ai/access.js';
import { methodForModel } from '../ai/catalog.js';
import { routerAliases } from '../ai/resolve.js';
import type { AIMethod } from '../ai/types.js';
import type { FrogBot } from '../frogbot.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { matchLivePath, openLiveTranscription, sendLiveAudio } from './live-transcription.js';

type HandleGatewayRequestArgs = {
  frogbot: FrogBot;
  request: Request;
};

export type GatewayHandler = (request: Request) => Promise<Response>;

export function createGatewayHandler(frogbot: FrogBot): GatewayHandler {
  return (request) => handleGatewayRequest({ frogbot, request });
}

function decodedPath(pathname: string): string | undefined {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
}

const ROUTE_METHODS: Record<keyof Gateway['routes'], AIMethod | undefined> = {
  '/chat/completions': 'generateText',
  '/messages': 'generateText',
  '/messages/count_tokens': 'generateText',
  '/responses': 'generateText',
  '/images/generations': 'generateImage',
  '/audio/speech': 'generateSpeech',
  '/videos/generations': 'generateVideo',
  '/embeddings': 'embed',
  '/audio/transcriptions': 'transcribe',
  '/rerank': 'rerank',
  '/evaluate': 'evaluate',
  '/models': undefined,
};

function methodForPath(pathname: string): AIMethod | undefined {
  return Object.entries(ROUTE_METHODS).find(([route]) => pathname.endsWith(route))?.[1];
}

type ErrorFormat = 'openai' | 'anthropic';

function errorResponse(format: ErrorFormat, error: StatusError): Response {
  const { body, status } = toStatusErrorResponse(format, error);

  return Response.json(body, { status });
}

function accessErrorResponse(format: ErrorFormat, error: unknown): Response | undefined {
  if (isGatewayError(error)) {
    const { body, status } =
      format === 'anthropic' ? toAnthropicErrorResponse(error) : toOpenAIErrorResponse(error);

    return Response.json(body, { status });
  }

  if (
    error instanceof Error &&
    'status' in error &&
    'code' in error &&
    typeof error.status === 'number'
  ) {
    const param = 'param' in error && typeof error.param === 'string' ? error.param : null;

    return errorResponse(format, {
      status: error.status,
      message: error.message,
      code: String(error.code),
      param,
    });
  }
}

async function filterModelList({
  req,
  response,
}: {
  req: FrogBotRequest;
  response: Response;
}): Promise<Response> {
  if (response.status !== 200) return response;

  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { data?: unknown } | null;

  if (!Array.isArray(body?.data)) return response;

  const entries = body.data as { id: string }[];
  let allowed: boolean[];
  try {
    allowed = await Promise.all(
      entries.map(({ id }) => canUseAIModel({ req, method: methodForModel(id), model: id })),
    );
  } catch (error) {
    const { body: errorBody, status } = toOpenAIErrorResponse(error);

    return Response.json(errorBody, { status });
  }

  const headers = new Headers(response.headers);
  headers.delete('content-length');

  return Response.json(
    { object: 'list', data: entries.filter((_, index) => allowed[index]) },
    { status: 200, headers },
  );
}

async function readRequestedModel(request: Request): Promise<string | undefined> {
  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.startsWith('multipart/form-data')) {
    const model = (await request.clone().formData()).get('model');

    return typeof model === 'string' ? model : undefined;
  }

  const body = (await request.clone().json()) as { model?: unknown } | null;

  return typeof body?.model === 'string' ? body.model : undefined;
}

export async function handleGatewayRequest({
  frogbot,
  request,
}: HandleGatewayRequestArgs): Promise<Response> {
  const gateway = frogbot.gateway;
  const ai = frogbot.config.ai;
  if (!gateway || !ai) {
    throw new Error('AI is not configured. Add an `ai` block to your FrogBot config.');
  }

  const url = new URL(request.url);
  url.pathname = url.pathname.replace(/^\/api(?=\/|$)/, '') || '/';
  const pathname = decodedPath(url.pathname);
  const format: ErrorFormat = /\/messages(?:\/count_tokens)?$/.test(pathname ?? '')
    ? 'anthropic'
    : 'openai';

  if (pathname === undefined) {
    return errorResponse(format, {
      status: 404,
      message: 'Unknown route.',
      code: 'resource_not_found',
    });
  }

  const req = await frogbot.createRequest({ headers: request.headers });
  const payloadReq = toPayloadRequest(req);
  const { responseHeaders, user } = await executeAuthStrategies({
    canSetHeaders: false,
    headers: request.headers,
    payload: payloadReq.payload,
    req: payloadReq,
  });

  payloadReq.responseHeaders = responseHeaders;
  payloadReq.user = user;
  if (!req.user) return errorResponse(format, { status: 401, message: 'Unauthorized' });

  const live = request.method === 'POST' ? matchLivePath(pathname) : undefined;
  if (live) {
    try {
      return live.id === undefined
        ? await openLiveTranscription({ frogbot, req, request })
        : await sendLiveAudio({ req, request, id: live.id, end: live.end });
    } catch (error) {
      const response = accessErrorResponse(format, error);
      if (response) return response;

      throw error;
    }
  }

  const method = methodForPath(pathname);
  if (method) {
    const model = await readRequestedModel(request).catch(() => null);

    if (model === null) {
      return errorResponse(format, {
        status: 400,
        message: 'Invalid request body.',
        code: 'invalid_request_body',
      });
    }

    try {
      const resolved = resolveModelAlias({
        model: model ?? '',
        aliases: routerAliases(ai.routers),
        registry: gateway.registry,
      });

      await enforceAIAccess({ req, method, model: resolved, config: ai });
    } catch (error) {
      const response = accessErrorResponse(format, error);
      if (response) return response;

      throw error;
    }
  }

  const forwarded = new Request(url, request);
  const response = await gateway.handler(forwarded, { context: { req } });

  if (request.method === 'GET' && /\/models$/.test(pathname)) {
    return filterModelList({ req, response });
  }

  return response;
}

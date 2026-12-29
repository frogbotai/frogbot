import {
  APIError,
  getDataLoader,
  type PayloadRequest,
  type SanitizedCollectionConfig,
} from 'payload';

import type { FrogBotRequest } from '../types/request.js';
import { checkSessionLease, withAuthOperation } from './operation.js';
import { isSignInCollection } from './signIn/isSignInCollection.js';

type AuthOperation = Parameters<typeof withAuthOperation>[0]['operation'];

const SESSION_OPERATIONS: Record<string, AuthOperation | undefined> = {
  '/login': 'login',
  '/logout': 'logout',
  '/refresh-token': 'refresh',
  '/reset-password': 'resetPassword',
};

function limitBody(): TransformStream<Uint8Array, Uint8Array> {
  let size = 0;

  return new TransformStream({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > 1_048_576) throw new APIError('Authentication request body exceeds 1 MiB.', 413);

      controller.enqueue(chunk);
    },
  });
}

async function bufferAuthRequest(req: PayloadRequest): Promise<PayloadRequest> {
  req.signal?.throwIfAborted();
  if (!req.body) return req;
  if (!req.url) throw new APIError('Authentication request URL is missing.', 400);

  const signal = AbortSignal.any([
    AbortSignal.timeout(10_000),
    ...(req.signal ? [req.signal] : []),
  ]);

  let body: ArrayBuffer;

  try {
    body = await new Response(req.body.pipeThrough(limitBody(), { signal })).arrayBuffer();
  } catch (error) {
    if (!signal.aborted) throw error;

    throw new APIError('Authentication request body timed out or was aborted.', 408);
  }

  const buffered = Object.assign(
    new Request(req.url, {
      method: req.method,
      headers: req.headers,
      body,
      signal: req.signal,
    }),
    Object.fromEntries(Object.entries(req)),
  ) as PayloadRequest;

  buffered.payloadDataLoader = getDataLoader(buffered);

  return buffered;
}

export function coordinateAuthEndpoints({
  collection,
  attachFrogBot,
}: {
  collection: SanitizedCollectionConfig;
  attachFrogBot: (req: PayloadRequest) => Promise<FrogBotRequest>;
}): void {
  if (!isSignInCollection(collection)) return;
  collection.hooks.afterOperation = [...collection.hooks.afterOperation, checkSessionLease];
  if (!collection.endpoints) return;

  collection.endpoints = collection.endpoints.map((endpoint) => {
    const operation = endpoint.method === 'post' ? SESSION_OPERATIONS[endpoint.path] : undefined;

    if (!operation) return endpoint;

    return {
      ...endpoint,
      handler: async (incoming) => {
        const req = await bufferAuthRequest(incoming);

        return withAuthOperation({
          req: await attachFrogBot(req),
          collectionSlug: collection.slug,
          operation,
          fn: async () => endpoint.handler(req),
        });
      },
    };
  });
}

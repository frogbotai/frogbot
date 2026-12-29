import type { Endpoint } from '../endpoints/types.js';
import { frogbotError } from '../errors/catalog.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { onStopSignal } from '../utilities/stopSignal.js';
import { publishesChanges } from './hooks.js';
import { getChangesRuntime } from './runtime.js';
import type { RecordChange } from './types.js';

const KEEP_ALIVE_MS = 30_000;

const streams = new Set<() => void>();
let stopping = false;

function endStreams(): undefined {
  stopping = true;

  for (const close of [...streams]) close();
}

function parseCollections(req: FrogBotRequest): ReadonlySet<string> | null {
  const param = req.searchParams.get('collections');

  if (param === null) return null;

  const slugs = param
    .split(',')
    .map((slug) => slug.trim())
    .filter(Boolean);

  if (!slugs.length) {
    throw frogbotError('request.invalid', {
      detail: '`collections`: name at least one collection, or leave it out for all of them.',
    });
  }

  const unknown = slugs.filter((slug) => {
    const collection = toPayloadRequest(req).payload.collections[slug]?.config;

    return !collection || !publishesChanges(collection);
  });

  if (unknown.length) {
    throw frogbotError('request.invalid', {
      detail: `\`collections\`: no app collection named ${unknown.map((slug) => `'${slug}'`).join(', ')}.`,
    });
  }

  return new Set(slugs);
}

async function streamChanges(req: FrogBotRequest): Promise<Response> {
  const { headers, payload, user } = toPayloadRequest(req);
  const runtime = getChangesRuntime(payload);

  if (!user) throw frogbotError('auth.unauthenticated');

  if (!runtime) throw frogbotError('internal');

  const collections = parseCollections(req);
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let unsubscribe = () => {};

  let closed = false;

  const body = new ReadableStream<Uint8Array>({
    start(started) {
      controller = started;
    },
    cancel: stop,
  });

  const keepAlive = setInterval(() => write(': keep-alive\n\n'), KEEP_ALIVE_MS);

  function write(text: string) {
    try {
      controller.enqueue(encoder.encode(text));
    } catch {
      stop();
    }
  }

  function stop() {
    closed = true;
    clearInterval(keepAlive);
    unsubscribe();
    streams.delete(close);
    req.signal?.removeEventListener('abort', close);
  }

  function close() {
    stop();

    try {
      controller.close();
    } catch {
      return;
    }
  }

  req.signal?.addEventListener('abort', close, { once: true });
  streams.add(close);

  if (!stopping) onStopSignal(endStreams);

  write(': connected\n\n');

  try {
    unsubscribe = await runtime.subscribe({
      close,
      collections,
      headers: new Headers(headers),
      send: (changes: RecordChange[]) =>
        write(`event: changes\ndata: ${JSON.stringify(changes)}\n\n`),
    });
  } catch (error) {
    stop();

    throw error;
  }

  if (closed || stopping || req.signal?.aborted) close();

  return new Response(body, {
    headers: {
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'close',
      'Content-Type': 'text/event-stream; charset=utf-8',
      'X-Accel-Buffering': 'no',
    },
  });
}

export function buildChangesEndpoint(): Endpoint {
  return { path: '/frogbot/changes', method: 'get', handler: streamChanges };
}

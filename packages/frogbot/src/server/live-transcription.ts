import { resolveModelAlias } from '@frogbotai/gateway';
import {
  BodyTooLargeError,
  ModelCannotStreamError,
  NotFoundError,
  RequestValidationError,
} from '@frogbotai/gateway/errors';
import {
  APICallError,
  LoadAPIKeyError,
  NoTranscriptGeneratedError,
  UnsupportedFunctionalityError,
} from 'ai';

import { routerAliases } from '../ai/resolve.js';
import type { ModelId } from '../ai/types.js';
import type { FrogBot } from '../frogbot.js';
import type { FrogBotRequest } from '../types/request.js';

/** What went wrong on a live dictation, sent in place of the vendor's message. */
export type LiveTranscriptionErrorCode = 'unavailable' | 'not-allowed' | 'no-speech' | 'failed';

const LIVE_PATH = /\/audio\/transcriptions\/live(?:\/([^/]+)(\/end)?)?$/;
const IDLE_MS = 10_000;
const MAX_BODY_BYTES = 256 * 1024;

type LiveSession = {
  owner: string;
  write: (chunk: Uint8Array) => void;
  end: () => void;
};

const sessions = new Map<string, LiveSession>();

function ownerOf(req: FrogBotRequest): string {
  return `${req.user?.collection ?? ''}:${String(req.user?.id ?? '')}`;
}

/** Matches `/audio/transcriptions/live`, its chunk path `/live/<id>` and its end path `/live/<id>/end`. */
export function matchLivePath(pathname: string): { id?: string; end: boolean } | undefined {
  const match = LIVE_PATH.exec(pathname);

  return match ? { id: match[1], end: match[2] !== undefined } : undefined;
}

function liveErrorCode(error: unknown): LiveTranscriptionErrorCode {
  if (NoTranscriptGeneratedError.isInstance(error)) return 'no-speech';
  if (UnsupportedFunctionalityError.isInstance(error) || LoadAPIKeyError.isInstance(error)) {
    return 'unavailable';
  }

  if (APICallError.isInstance(error) && [401, 403, 404].includes(error.statusCode ?? 0)) {
    return 'unavailable';
  }

  return 'failed';
}

function parseOpenBody(bytes: Buffer) {
  try {
    return JSON.parse(bytes.toString('utf8')) as {
      model?: unknown;
      language?: unknown;
      sampleRate?: unknown;
    } | null;
  } catch {
    return null;
  }
}

async function readOpenBody(request: Request) {
  const body = parseOpenBody(await readBody(request, 'Request body is too large.'));

  if (typeof body?.model !== 'string' || !body.model) {
    throw new RequestValidationError({ message: '`model` must be a model ID.', param: 'model' });
  }

  const { sampleRate } = body;
  if (
    typeof sampleRate !== 'number' ||
    !Number.isInteger(sampleRate) ||
    sampleRate < 8000 ||
    sampleRate > 48000
  ) {
    throw new RequestValidationError({
      message: '`sampleRate` must be a whole number of Hz from 8000 to 48000.',
      param: 'sampleRate',
    });
  }

  if (body.language !== undefined && typeof body.language !== 'string') {
    throw new RequestValidationError({
      message: '`language` must be a string.',
      param: 'language',
    });
  }

  return { model: body.model, sampleRate, language: body.language };
}

async function readBody(request: Request, tooLarge: string): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let bytes = 0;

  for await (const part of request.body ?? []) {
    bytes += part.byteLength;

    if (bytes > MAX_BODY_BYTES) {
      throw new BodyTooLargeError({ message: tooLarge, param: 'body' });
    }

    parts.push(part);
  }

  return Buffer.concat(parts);
}

/**
 * Opens a live dictation: `{ model, sampleRate, language? }` in, Server-Sent Events out. The first
 * event is `session` with the id the audio goes to, then `text` events `{ text, final }`, then
 * `done`, or `error` with a code. Throws the gateway's errors for a bad body, a refused user or a
 * model that can't stream.
 */
export async function openLiveTranscription({
  frogbot,
  req,
  request,
}: {
  frogbot: FrogBot;
  req: FrogBotRequest;
  request: Request;
}): Promise<Response> {
  const { model, sampleRate, language } = await readOpenBody(request);
  const resolved = resolveModelAlias({
    model,
    aliases: routerAliases(frogbot.config.ai?.routers),
    registry: frogbot.gateway!.registry,
  });

  const id = crypto.randomUUID();
  const abort = new AbortController();
  let audio!: ReadableStreamDefaultController<Uint8Array>;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let audioOpen = true;
  let idledOut = false;

  const touch = () => {
    clearTimeout(idle);

    idle = setTimeout(() => {
      idledOut = true;
      abort.abort(new Error('No audio or words for 10 seconds'));
    }, IDLE_MS);
  };

  const endAudio = () => {
    if (!audioOpen) return;
    audioOpen = false;
    touch();
    audio.close();
  };

  request.signal.addEventListener('abort', () => abort.abort(), { once: true });

  const result = await frogbot
    .streamTranscribe({
      model: resolved as ModelId,
      req,
      audio: new ReadableStream<Uint8Array>({
        start: (controller) => {
          audio = controller;
        },
        cancel: () => {
          audioOpen = false;
        },
      }),
      inputAudioFormat: { type: 'audio/pcm', rate: sampleRate },
      ...(language && { language }),
      abortSignal: abort.signal,
    })
    .catch((error: unknown) => {
      throw UnsupportedFunctionalityError.isInstance(error)
        ? new ModelCannotStreamError(resolved)
        : error;
    });

  const close = () => {
    clearTimeout(idle);
    sessions.delete(id);
  };

  sessions.set(id, {
    owner: ownerOf(req),
    write: (chunk) => {
      if (!audioOpen) return;
      touch();
      audio.enqueue(chunk);
    },
    end: endAudio,
  });

  touch();

  const encoder = new TextEncoder();
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (cancelled) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      send('session', { id });

      let partial = '';
      try {
        for await (const part of result.fullStream) {
          touch();
          if (part.type === 'error') throw part.error;
          if (part.type === 'transcript-delta') partial += part.delta;
          if (part.type === 'transcript-partial') partial = part.text;
          if (part.type === 'transcript-delta' || part.type === 'transcript-partial') {
            send('text', { text: partial.trimStart(), final: false });
          }

          if (part.type === 'transcript-final') {
            partial = '';
            send('text', { text: part.text.trim(), final: true });
          }
        }

        if (idledOut) throw abort.signal.reason;
        send('done', {});
      } catch (error) {
        if (idledOut) {
          send('error', { code: 'failed' });
        } else if (!abort.signal.aborted) {
          frogbot.logger.warn(
            { err: error, model: resolved },
            '[frogbot] Live transcription failed',
          );

          send('error', { code: liveErrorCode(error) });
        }
      } finally {
        close();
        if (!cancelled) controller.close();
      }
    },
    cancel() {
      cancelled = true;
      close();
      abort.abort();
    },
  });

  return new Response(body, {
    headers: {
      'Cache-Control': 'no-cache, no-transform',
      'Content-Type': 'text/event-stream; charset=utf-8',
      'X-Accel-Buffering': 'no',
    },
  });
}

/** Adds a chunk of 16-bit mono PCM to a live dictation, or ends its audio (`end`). Not found for anyone but its owner. */
export async function sendLiveAudio({
  req,
  request,
  id,
  end,
}: {
  req: FrogBotRequest;
  request: Request;
  id: string;
  end: boolean;
}): Promise<Response> {
  const session = sessions.get(id);

  if (!session || session.owner !== ownerOf(req)) {
    throw new NotFoundError('No live dictation with this id.');
  }

  if (end) {
    session.end();

    return new Response(null, { status: 204 });
  }

  const chunk = await readBody(request, 'Audio chunk is too large.');

  if (chunk.byteLength > 0) session.write(chunk);

  return new Response(null, { status: 204 });
}

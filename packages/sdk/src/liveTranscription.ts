/** What went wrong on a live dictation. The server logs the vendor's message and sends only this. */
export type AILiveTranscriptionErrorCode = 'unavailable' | 'not-allowed' | 'no-speech' | 'failed';

/** A live dictation that failed, with its `code`. */
export class AILiveTranscriptionError extends Error {
  readonly code: AILiveTranscriptionErrorCode;

  constructor(code: AILiveTranscriptionErrorCode, options?: ErrorOptions) {
    super(`Live transcription failed: ${code}`, options);
    this.name = 'AILiveTranscriptionError';
    this.code = code;
  }
}

export type AILiveTranscriptionRequest = {
  model: string;
  /** 16-bit little-endian mono PCM at `sampleRate`, as it is recorded. When it ends, the last words arrive and the stream ends. */
  audio: AsyncIterable<Uint8Array>;
  sampleRate: number;
  /** As the vendor writes it, such as `en` or `es-US`. Unset: the vendor detects it, where it can. */
  language?: string;
};

/** The current segment: `final` once it won't change, else words that may still be revised. */
export type AILiveTranscriptionUpdate = { text: string; final: boolean };

type Send = (path: string, init: RequestInit & { json?: unknown }) => Promise<Response>;

const LIVE_PATH = '/v1/audio/transcriptions/live';
const SEND_EVERY_MS = 250;
const MAX_BODY_BYTES = 256 * 1024;
const REASON_WAIT_MS = 1000;

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.byteLength, 0));
  let offset = 0;

  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return out;
}

async function* serverEvents(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });

      let end = buffer.indexOf('\n\n');

      while (end !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        end = buffer.indexOf('\n\n');

        const event = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (event && data !== undefined) yield { event, data: JSON.parse(data) as unknown };
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function sendAudio({
  audio,
  send,
  path,
  signal,
}: {
  audio: AsyncIterable<Uint8Array>;
  send: Send;
  path: string;
  signal: AbortSignal;
}) {
  const queue: Uint8Array[] = [];
  let ended = false;
  let wake: (() => void) | undefined;
  const notify = () => {
    wake?.();
    wake = undefined;
  };

  const reading = (async () => {
    try {
      for await (const chunk of audio) {
        if (signal.aborted) break;
        queue.push(chunk);
        notify();
      }
    } finally {
      ended = true;
      notify();
    }
  })();

  let last = 0;

  while (!signal.aborted) {
    if (queue.length === 0) {
      if (ended) break;

      await new Promise<void>((resolve) => {
        wake = resolve;
      });

      continue;
    }

    const wait = last + SEND_EVERY_MS - Date.now();
    if (wait > 0 && !ended) await new Promise((resolve) => setTimeout(resolve, wait));
    last = Date.now();

    const batch = concat(queue.splice(0));

    for (let offset = 0; offset < batch.byteLength && !signal.aborted; offset += MAX_BODY_BYTES) {
      await send(path, {
        method: 'POST',
        body: batch.subarray(offset, offset + MAX_BODY_BYTES) as BodyInit,
        headers: { 'Content-Type': 'application/octet-stream' },
        signal,
      });
    }
  }

  await reading;
  if (!signal.aborted) await send(`${path}/end`, { method: 'POST', signal });
}

function openErrorCode(error: unknown): AILiveTranscriptionErrorCode {
  const { status, code } = error as { status?: unknown; code?: unknown };

  if (status === 401 || status === 403) return 'not-allowed';
  if (code === 'model_cannot_stream' || status === 404) return 'unavailable';

  return 'failed';
}

/**
 * Streams `audio` to the live route and yields `{ text, final }` as the words arrive. Ending
 * `audio` asks for the last words; aborting `signal` drops the dictation at once.
 */
export async function* liveTranscription(
  send: Send,
  input: AILiveTranscriptionRequest,
  { signal }: { signal?: AbortSignal } = {},
): AsyncGenerator<AILiveTranscriptionUpdate, void, undefined> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', abort, { once: true });

  let failure: AILiveTranscriptionError | undefined;

  try {
    const response = await send(LIVE_PATH, {
      method: 'POST',
      json: {
        model: input.model,
        sampleRate: input.sampleRate,
        ...(input.language && { language: input.language }),
      },
      signal: controller.signal,
    }).catch((error: unknown) => {
      if (controller.signal.aborted) throw error;
      throw new AILiveTranscriptionError(openErrorCode(error), { cause: error });
    });

    if (!response.body) throw new AILiveTranscriptionError('failed');

    for await (const { event, data } of serverEvents(response.body)) {
      if (event === 'session') {
        const { id } = data as { id: string };

        sendAudio({
          audio: input.audio,
          send,
          path: `${LIVE_PATH}/${encodeURIComponent(id)}`,
          signal: controller.signal,
        }).catch((error: unknown) => {
          const giveUp = () => {
            if (controller.signal.aborted) return;
            failure = new AILiveTranscriptionError('failed', { cause: error });
            controller.abort(failure);
          };

          if ((error as { status?: unknown }).status === 404) setTimeout(giveUp, REASON_WAIT_MS);
          else giveUp();
        });
      }

      if (event === 'text') yield data as AILiveTranscriptionUpdate;
      if (event === 'done') return;
      if (event === 'error') {
        throw new AILiveTranscriptionError((data as { code: AILiveTranscriptionErrorCode }).code);
      }
    }

    throw new AILiveTranscriptionError('failed');
  } catch (error) {
    throw (
      failure ??
      (error instanceof AILiveTranscriptionError || signal?.aborted
        ? error
        : new AILiveTranscriptionError('failed', { cause: error }))
    );
  } finally {
    signal?.removeEventListener('abort', abort);
    controller.abort();
  }
}

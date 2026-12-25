import {
  type Experimental_TranscriptionModelV4StreamOptions,
  type Experimental_TranscriptionModelV4StreamPart,
  type Experimental_TranscriptionModelV4StreamResult,
  InvalidArgumentError,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';

import { type CallOptions, createModelHooks, type ModelHookOptions } from './modelHooks.js';

const BYTES_PER_SAMPLE: Record<string, number> = {
  'audio/pcm': 2,
  'audio/pcmu': 1,
  'audio/pcma': 1,
};

function audioSeconds(
  bytes: number,
  format: Experimental_TranscriptionModelV4StreamOptions['inputAudioFormat'],
): number | undefined {
  const size = BYTES_PER_SAMPLE[format.type];

  return size && format.rate ? bytes / (size * format.rate) : undefined;
}

function decodedBytes(chunk: Uint8Array | string): number {
  if (typeof chunk !== 'string') return chunk.byteLength;

  const padding = chunk.endsWith('==') ? 2 : chunk.endsWith('=') ? 1 : 0;

  return Math.floor((chunk.length * 3) / 4) - padding;
}

function countBytes(
  audio: ReadableStream<Uint8Array | string>,
  onChunk: (bytes: number) => void,
): ReadableStream<Uint8Array | string> {
  return audio.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        onChunk(decodedBytes(chunk));
        controller.enqueue(chunk);
      },
    }),
  );
}

function wrapTranscriptionStream(args: {
  hooks: ReturnType<typeof createModelHooks>;
  response?: unknown;
  seconds: (reported?: number) => number | undefined;
  stream: ReadableStream<Experimental_TranscriptionModelV4StreamPart>;
}): ReadableStream<Experimental_TranscriptionModelV4StreamPart> {
  const reader = args.stream.getReader();
  let finished = false;
  let warnings: unknown[] | undefined;

  const report = (seconds: number | undefined) =>
    args.hooks.afterUpstream({
      response: args.response,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        ...(seconds !== undefined && { audioSeconds: seconds }),
      },
      warnings,
    });

  const succeed = async (reported?: number) => {
    finished = true;
    await report(args.seconds(reported));
  };

  const fail = async (error: unknown) => {
    finished = true;
    const seconds = args.seconds();
    if (seconds) await report(seconds);
    await args.hooks.afterError(error);
  };

  return new ReadableStream<Experimental_TranscriptionModelV4StreamPart>({
    async pull(controller) {
      try {
        const next = await reader.read();
        if (next.done) {
          if (!finished) await succeed();
          controller.close();

          return;
        }

        const part = next.value;
        if (part.type === 'stream-start') warnings = part.warnings;
        if (part.type === 'error' && !finished) await fail(part.error);
        if (part.type === 'finish' && !finished) await succeed(part.durationInSeconds);

        controller.enqueue(part);
      } catch (error) {
        if (!finished) await fail(error);
        controller.error(error);
      }
    },
    async cancel(reason) {
      if (!finished) await fail(reason ?? new Error('Transcription stream was cancelled.'));
      await reader.cancel(reason);
    },
  });
}

function clipOnlyError(error: unknown): unknown {
  return InvalidArgumentError.isInstance(error) && error.argument === 'modelId'
    ? new UnsupportedFunctionalityError({
        functionality: 'streaming transcription',
        message: error.message,
      })
    : error;
}

/**
 * Hooks a streamed transcription: `beforeUpstream` at the call, then one `afterUpstream` with the
 * seconds of audio sent when the stream finishes. When it fails or is cancelled after audio was
 * sent, the `afterUpstream` comes first, so the audio is billed, then one `afterError`. A clip-only
 * model rejects with `UnsupportedFunctionalityError`, including Google's, which calls it a bad
 * `modelId`.
 */
export async function streamTranscription(args: {
  doStream: (
    options: Experimental_TranscriptionModelV4StreamOptions,
  ) => PromiseLike<Experimental_TranscriptionModelV4StreamResult>;
  callOptions: Experimental_TranscriptionModelV4StreamOptions;
  options: ModelHookOptions;
}): Promise<Experimental_TranscriptionModelV4StreamResult> {
  const hooks = createModelHooks(args.options);
  const callOptions: CallOptions = args.callOptions;
  await hooks.beforeUpstream(callOptions);

  let bytes = 0;
  const audio = countBytes(args.callOptions.audio, (size) => {
    bytes += size;
  });

  try {
    const result = await hooks.run(() =>
      args.doStream({
        ...args.callOptions,
        headers: callOptions.headers,
        providerOptions: callOptions.providerOptions as typeof args.callOptions.providerOptions,
        audio,
      }),
    );

    return {
      ...result,
      stream: wrapTranscriptionStream({
        hooks,
        response: result.response,
        seconds: (reported) => reported ?? audioSeconds(bytes, args.callOptions.inputAudioFormat),
        stream: result.stream,
      }),
    };
  } catch (cause) {
    const error = clipOnlyError(cause);

    await hooks.afterError(error);
    throw error;
  }
}

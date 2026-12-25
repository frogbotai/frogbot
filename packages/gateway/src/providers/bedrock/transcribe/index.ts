import {
  APICallError,
  type Experimental_TranscriptionModelV4StreamOptions as StreamOptions,
  type Experimental_TranscriptionModelV4StreamPart as StreamPart,
  type Experimental_TranscriptionModelV4StreamResult as StreamResult,
  InvalidArgumentError,
  LoadAPIKeyError,
  type TranscriptionModelV4,
  type TranscriptionModelV4Result,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import {
  convertBase64ToUint8Array,
  getWebSocketConstructor,
  isValidHostnamePart,
  waitForWebSocketBufferDrain,
  type WebSocketConstructor,
  type WebSocketLike,
} from '@ai-sdk/provider-utils';
import { EventStreamCodec, type MessageHeaders } from '@smithy/eventstream-codec';

import { presignTranscribeUrl, type TranscribeCredentials, transcribeEndpoint } from './sign.js';

/** The language Amazon gets when the call names none. */
export const DEFAULT_TRANSCRIBE_LANGUAGE = 'en-US';

const DOCS = 'https://docs.frogbot.ai/ai/overview#amazon-transcribe';

const MIN_SAMPLE_RATE = 8000;
const BYTES_PER_SAMPLE = 2;
const MAX_SAMPLE_RATE = 48000;
const MAX_EVENT_SECONDS = 1;

const STATUS_BY_EXCEPTION: Record<string, number> = {
  BadRequestException: 400,
  AccessDeniedException: 403,
  UnrecognizedClientException: 403,
  ConflictException: 409,
  LimitExceededException: 429,
  InternalFailureException: 500,
  ServiceUnavailableException: 503,
};

export type BedrockTranscribeSettings = {
  region: string;
  /** Resolves the AWS credentials the stream is signed with. */
  credentials: () => Promise<TranscribeCredentials>;
  vocabularyName?: string;
  /** For tests: the WebSocket to open. Default: the runtime's global `WebSocket`. */
  webSocket?: WebSocketConstructor;
  /** For tests: the signing time, `YYYYMMDDTHHMMSSZ`. */
  datetime?: () => string;
};

type TranscribeResult = {
  ResultId?: string;
  StartTime?: number;
  EndTime?: number;
  IsPartial?: boolean;
  ChannelId?: string;
  Alternatives?: { Transcript?: string }[];
};

const codec = new EventStreamCodec(
  (bytes) => new TextDecoder().decode(bytes),
  (text) => new TextEncoder().encode(text),
);

function headerString(headers: MessageHeaders, name: string): string | undefined {
  const header = headers[name];

  return header?.type === 'string' ? header.value : undefined;
}

function exceptionMessage(body: string): string | undefined {
  if (!body) return undefined;

  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === 'object' && 'Message' in parsed) {
      return typeof parsed.Message === 'string' && parsed.Message ? parsed.Message : undefined;
    }
  } catch {
    return body;
  }

  return undefined;
}

/** One `AudioEvent` message. An empty body tells Amazon the audio has ended. */
export function encodeAudioEvent(audio: Uint8Array): Uint8Array {
  return codec.encode({
    headers: {
      ':content-type': { type: 'string', value: 'application/octet-stream' },
      ':event-type': { type: 'string', value: 'AudioEvent' },
      ':message-type': { type: 'string', value: 'event' },
    },
    body: audio,
  });
}

function languageOf(options: StreamOptions): string {
  const language = options.providerOptions?.bedrock?.language;

  return typeof language === 'string' && language ? language : DEFAULT_TRANSCRIBE_LANGUAGE;
}

function sampleRateOf(options: StreamOptions): number {
  const { type, rate } = options.inputAudioFormat;
  if (
    type !== 'audio/pcm' ||
    rate == null ||
    !Number.isInteger(rate) ||
    rate < MIN_SAMPLE_RATE ||
    rate > MAX_SAMPLE_RATE
  ) {
    throw new InvalidArgumentError({
      argument: 'inputAudioFormat',
      message: `Amazon Transcribe streams audio/pcm (16-bit little-endian, mono) at ${MIN_SAMPLE_RATE} to ${MAX_SAMPLE_RATE} Hz.`,
    });
  }

  return rate;
}

/**
 * Amazon Transcribe's streaming API as an AI SDK transcription model. It signs the WebSocket URL
 * with the Bedrock entry's credentials and frames audio as AWS event-stream `AudioEvent`s, so an
 * app installs no AWS client. Recorded clips are not supported: `doGenerate` throws.
 */
export class BedrockTranscribeModel implements TranscriptionModelV4 {
  readonly specificationVersion = 'v4';
  readonly provider = 'bedrock.transcribe';
  readonly modelId = 'transcribe';

  constructor(private readonly settings: BedrockTranscribeSettings) {}

  doGenerate(): PromiseLike<TranscriptionModelV4Result> {
    return Promise.reject(
      new UnsupportedFunctionalityError({
        functionality: 'Amazon Transcribe for recorded audio; bedrock/transcribe streams only',
      }),
    );
  }

  async doStream(options: StreamOptions): Promise<StreamResult> {
    const { region, vocabularyName } = this.settings;
    if (!isValidHostnamePart(region)) {
      throw new InvalidArgumentError({
        argument: 'region',
        message: 'Invalid AWS region. Expected a single DNS label (letters, digits and hyphens).',
      });
    }

    const sampleRate = sampleRateOf(options);
    const query = { region, languageCode: languageOf(options), sampleRate, vocabularyName };

    let credentials: TranscribeCredentials;
    try {
      credentials = await this.settings.credentials();
    } catch (error) {
      throw new LoadAPIKeyError({
        message: `Amazon Transcribe needs AWS credentials: ${error instanceof Error ? error.message : String(error)} See ${DOCS}`,
      });
    }

    const url = await presignTranscribeUrl({
      query,
      credentials,
      datetime: this.settings.datetime?.(),
    });

    const endpoint = transcribeEndpoint(region).toString();
    const WebSocketImpl = getWebSocketConstructor(this.settings.webSocket);
    const timestamp = new Date();

    return {
      request: { body: query },
      response: { timestamp, modelId: this.modelId },
      stream: openStream({ url, endpoint, query, options, sampleRate, WebSocketImpl }),
    };
  }
}

function openStream(args: {
  url: string;
  endpoint: string;
  query: object;
  options: StreamOptions;
  sampleRate: number;
  WebSocketImpl: WebSocketConstructor;
}): ReadableStream<StreamPart> {
  const { url, endpoint, query, options, sampleRate, WebSocketImpl } = args;
  let finished = false;
  let cleanup = () => {};

  return new ReadableStream<StreamPart>({
    start(controller) {
      let socket: WebSocketLike | undefined;
      let reader: ReadableStreamDefaultReader<Uint8Array | string> | undefined;
      let opened = false;
      let inputEnded = false;
      let bytesSent = 0;
      const finals: { text: string; startSecond: number; endSecond: number }[] = [];

      const refused = () =>
        new APICallError({
          message: `Amazon Transcribe refused the connection or couldn't be reached. Check the AWS keys, their permission to stream, and the region. See ${DOCS}`,
          url: endpoint,
          requestBodyValues: query,
          statusCode: 403,
        });

      const onAbort = () => fail(options.abortSignal?.reason ?? new Error('Aborted.'));

      cleanup = () => {
        options.abortSignal?.removeEventListener('abort', onAbort);
        void (reader ? reader.cancel() : options.audio.cancel()).catch(() => {});
        if (socket && socket.readyState <= 1) socket.close(1000);
      };

      function fail(error: unknown) {
        if (finished) return;
        finished = true;
        controller.error(error);
        cleanup();
      }

      function finish() {
        if (finished) return;
        finished = true;

        controller.enqueue({
          type: 'finish',
          text: finals.map((segment) => segment.text).join(' '),
          segments: finals,
          durationInSeconds: bytesSent / BYTES_PER_SAMPLE / sampleRate,
        });

        controller.close();
        cleanup();
      }

      function onResult(result: TranscribeResult) {
        const text = result.Alternatives?.[0]?.Transcript ?? '';
        const startSecond = result.StartTime ?? 0;
        const resultEnd = result.EndTime ?? startSecond;

        if (result.IsPartial) {
          controller.enqueue({
            type: 'transcript-partial',
            id: result.ResultId,
            text,
            startSecond,
            durationInSeconds: resultEnd - startSecond,
          });

          return;
        }

        if (text) finals.push({ text, startSecond, endSecond: resultEnd });

        controller.enqueue({
          type: 'transcript-final',
          id: result.ResultId,
          text,
          startSecond,
          endSecond: resultEnd,
        });
      }

      function onMessage(data: unknown) {
        if (finished) return;
        if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) {
          throw new Error('Amazon Transcribe sent a message that is not binary.');
        }

        const bytes =
          data instanceof ArrayBuffer
            ? new Uint8Array(data)
            : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

        const message = codec.decode(bytes);
        const messageType = headerString(message.headers, ':message-type');
        const body = new TextDecoder().decode(message.body);

        if (messageType === 'event') {
          if (headerString(message.headers, ':event-type') !== 'TranscriptEvent') return;
          const event = JSON.parse(body) as { Transcript?: { Results?: TranscribeResult[] } };

          for (const result of event.Transcript?.Results ?? []) onResult(result);

          return;
        }

        const name =
          headerString(message.headers, ':exception-type') ??
          headerString(message.headers, ':error-code') ??
          'UnknownError';

        const detail =
          headerString(message.headers, ':error-message') ?? exceptionMessage(body) ?? name;

        fail(
          new APICallError({
            message: `Amazon Transcribe ${name}: ${detail}`,
            url: endpoint,
            requestBodyValues: query,
            statusCode: STATUS_BY_EXCEPTION[name],
            responseBody: body,
            isRetryable:
              name === 'LimitExceededException' || name === 'ServiceUnavailableException',
          }),
        );
      }

      async function sendAudio(open: WebSocketLike) {
        reader = options.audio.getReader();
        const maxEventBytes = MAX_EVENT_SECONDS * sampleRate * BYTES_PER_SAMPLE;

        try {
          while (!finished) {
            const next = await reader.read();
            if (next.done || finished) break;
            const bytes =
              typeof next.value === 'string' ? convertBase64ToUint8Array(next.value) : next.value;

            for (let offset = 0; offset < bytes.byteLength && !finished; offset += maxEventBytes) {
              const event = bytes.subarray(offset, offset + maxEventBytes);

              open.send(encodeAudioEvent(event));
              bytesSent += event.byteLength;
              await waitForWebSocketBufferDrain(open, { abortSignal: options.abortSignal });
            }
          }
        } finally {
          reader.releaseLock();
          reader = undefined;
        }

        if (finished) return;
        inputEnded = true;
        open.send(encodeAudioEvent(new Uint8Array(0)));
      }

      if (options.abortSignal?.aborted) {
        onAbort();

        return;
      }

      options.abortSignal?.addEventListener('abort', onAbort, { once: true });

      const connection = new WebSocketImpl(url) as WebSocketLike & { binaryType?: string };
      connection.binaryType = 'arraybuffer';
      socket = connection;

      connection.onopen = () => {
        if (finished) return;
        opened = true;
        controller.enqueue({ type: 'stream-start', warnings: [] });
        void sendAudio(connection).catch(fail);
      };

      connection.onmessage = (event) => {
        try {
          onMessage(event.data);
        } catch (error) {
          fail(error);
        }
      };

      connection.onerror = () =>
        fail(opened ? new Error('Amazon Transcribe WebSocket error.') : refused());

      connection.onclose = (event) => {
        if (finished) return;

        if (!opened) {
          fail(refused());

          return;
        }

        const { code, reason } = (event ?? {}) as { code?: number; reason?: string };
        if (inputEnded && (code == null || code === 1000)) {
          finish();

          return;
        }

        fail(
          new Error(
            `Amazon Transcribe closed the stream${code != null ? ` (${code})` : ''}${reason ? `: ${reason}` : '.'}`,
          ),
        );
      };
    },
    cancel() {
      if (finished) return;
      finished = true;
      cleanup();
    },
  });
}

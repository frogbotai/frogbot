import {
  APICallError,
  type Experimental_TranscriptionModelV4StreamPart as StreamPart,
  InvalidArgumentError,
  LoadAPIKeyError,
  NoSuchModelError,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import { EventStreamCodec, type MessageHeaders } from '@smithy/eventstream-codec';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bedrockProvider } from '../../../../../packages/gateway/src/providers/bedrock/index.js';
import {
  BedrockTranscribeModel,
  type BedrockTranscribeSettings,
} from '../../../../../packages/gateway/src/providers/bedrock/transcribe/index.js';
import { presignTranscribeUrl } from '../../../../../packages/gateway/src/providers/bedrock/transcribe/sign.js';
import { DEFAULT_MODEL_CATALOG } from '../../../../../packages/gateway/src/providers/catalog.data.js';
import {
  type AIProvider,
  requireTranscriptionModel,
} from '../../../../../packages/gateway/src/providers/registry.js';

const codec = new EventStreamCodec(
  (bytes: Uint8Array) => new TextDecoder().decode(bytes),
  (text: string) => new TextEncoder().encode(text),
);

const CREDENTIALS = {
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
  sessionToken: 'session-token',
};

class FakeSocket {
  static last: FakeSocket | undefined;
  readyState = 0;
  binaryType = 'blob';
  sent: Uint8Array[] = [];
  closedWith: number | undefined;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  readonly url: string;

  constructor(url: string | URL) {
    this.url = String(url);
    FakeSocket.last = this;
  }

  send(data: string | Uint8Array | ArrayBuffer) {
    if (data instanceof Uint8Array) this.sent.push(data);
  }

  close(code?: number) {
    this.closedWith = code;
    this.readyState = 3;
  }

  open() {
    this.readyState = 1;
    this.onopen?.({});
  }

  receive(headers: MessageHeaders, body: unknown) {
    const bytes = codec.encode({
      headers,
      body: new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)),
    });

    this.onmessage?.({
      data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });
  }

  transcript(results: unknown[]) {
    this.receive(
      {
        ':message-type': { type: 'string', value: 'event' },
        ':event-type': { type: 'string', value: 'TranscriptEvent' },
        ':content-type': { type: 'string', value: 'application/json' },
      },
      { Transcript: { Results: results } },
    );
  }

  serverClose(code = 1000) {
    this.readyState = 3;
    this.onclose?.({ code, reason: '' });
  }
}

function model(settings: Partial<BedrockTranscribeSettings> = {}) {
  return new BedrockTranscribeModel({
    region: 'us-west-2',
    credentials: () => Promise.resolve(CREDENTIALS),
    webSocket: FakeSocket,
    ...settings,
  });
}

function audio(chunks: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);

      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<StreamPart>) {
  const parts: StreamPart[] = [];

  for await (const part of stream) parts.push(part);

  return parts;
}

function decodeSent(socket: FakeSocket) {
  return socket.sent.map((bytes) => {
    const message = codec.decode(bytes);
    const header = (name: string) => message.headers[name]?.value;

    return {
      eventType: header(':event-type'),
      messageType: header(':message-type'),
      contentType: header(':content-type'),
      body: Array.from(message.body),
    };
  });
}

const PCM = { type: 'audio/pcm', rate: 16000 };

function transcription(provider: AIProvider, modelName: string) {
  const resolved = requireTranscriptionModel({ provider, providerName: 'bedrock', modelName });
  if (resolved.specificationVersion !== 'v4' || !resolved.doStream) {
    throw new Error('bedrock/transcribe must stream.');
  }

  return { doStream: resolved.doStream.bind(resolved), model: resolved };
}

afterEach(() => {
  FakeSocket.last = undefined;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('presignTranscribeUrl', () => {
  it('signs the WebSocket URL exactly as AWS SignatureV4 presign does', async () => {
    const url = new URL(
      await presignTranscribeUrl({
        query: {
          region: 'us-west-2',
          languageCode: 'es-US',
          sampleRate: 16000,
          vocabularyName: 'acme-terms',
        },
        credentials: CREDENTIALS,
        datetime: '20261218T120000Z',
      }),
    );

    expect(url.origin).toBe('wss://transcribestreaming.us-west-2.amazonaws.com:8443');
    expect(url.pathname).toBe('/stream-transcription-websocket');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      'language-code': 'es-US',
      'media-encoding': 'pcm',
      'sample-rate': '16000',
      'vocabulary-name': 'acme-terms',
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': 'AKIDEXAMPLE/20261218/us-west-2/transcribe/aws4_request',
      'X-Amz-Date': '20261218T120000Z',
      'X-Amz-Expires': '300',
      'X-Amz-Security-Token': 'session-token',
      'X-Amz-SignedHeaders': 'host',
      'X-Amz-Signature': '795e83bad01ba57e457b2eff5898a945806cff7719e3c192bb769356bd208cb7',
    });
  });
});

describe('BedrockTranscribeModel.doStream', () => {
  it('frames audio as AudioEvents, ends with an empty one and maps partial and final results', async () => {
    const result = await model().doStream({
      audio: audio([new Uint8Array([1, 2, 3, 4]), new Uint8Array([5, 6])]),
      inputAudioFormat: PCM,
    });

    const parts = collect(result.stream);
    const socket = FakeSocket.last!;

    expect(socket.binaryType).toBe('arraybuffer');

    socket.open();
    await vi.waitFor(() => expect(socket.sent).toHaveLength(3));

    expect(decodeSent(socket)).toEqual([
      {
        eventType: 'AudioEvent',
        messageType: 'event',
        contentType: 'application/octet-stream',
        body: [1, 2, 3, 4],
      },
      {
        eventType: 'AudioEvent',
        messageType: 'event',
        contentType: 'application/octet-stream',
        body: [5, 6],
      },
      {
        eventType: 'AudioEvent',
        messageType: 'event',
        contentType: 'application/octet-stream',
        body: [],
      },
    ]);

    socket.transcript([
      {
        ResultId: 'r1',
        StartTime: 0,
        EndTime: 0.5,
        IsPartial: true,
        Alternatives: [{ Transcript: 'hello' }],
      },
    ]);

    socket.transcript([
      {
        ResultId: 'r1',
        StartTime: 0,
        EndTime: 1.2,
        IsPartial: false,
        Alternatives: [{ Transcript: 'Hello world.' }],
      },
    ]);

    socket.serverClose();

    expect(await parts).toEqual([
      { type: 'stream-start', warnings: [] },
      {
        type: 'transcript-partial',
        id: 'r1',
        text: 'hello',
        startSecond: 0,
        durationInSeconds: 0.5,
      },
      { type: 'transcript-final', id: 'r1', text: 'Hello world.', startSecond: 0, endSecond: 1.2 },
      {
        type: 'finish',
        text: 'Hello world.',
        segments: [{ text: 'Hello world.', startSecond: 0, endSecond: 1.2 }],
        durationInSeconds: 6 / 2 / 16000,
      },
    ]);
    expect(result.request?.body).toEqual({
      region: 'us-west-2',
      languageCode: 'en-US',
      sampleRate: 16000,
      vocabularyName: undefined,
    });
  });

  it('sends en-US with no language, the call language when given, and the vocabulary name', async () => {
    await model().doStream({ audio: audio([]), inputAudioFormat: PCM });

    expect(new URL(FakeSocket.last!.url).searchParams.get('language-code')).toBe('en-US');
    expect(new URL(FakeSocket.last!.url).searchParams.has('vocabulary-name')).toBe(false);

    await model({ vocabularyName: 'acme-terms' }).doStream({
      audio: audio([]),
      inputAudioFormat: { type: 'audio/pcm', rate: 24000 },
      providerOptions: { bedrock: { language: 'es-US' } },
    });

    const params = new URL(FakeSocket.last!.url).searchParams;

    expect(params.get('language-code')).toBe('es-US');
    expect(params.get('vocabulary-name')).toBe('acme-terms');
    expect(params.get('sample-rate')).toBe('24000');
  });

  it('fails the stream with an APICallError carrying the status of an AWS exception', async () => {
    const result = await model().doStream({ audio: audio([]), inputAudioFormat: PCM });
    const parts = collect(result.stream);
    const socket = FakeSocket.last!;
    socket.open();

    socket.receive(
      {
        ':message-type': { type: 'string', value: 'exception' },
        ':exception-type': { type: 'string', value: 'BadRequestException' },
      },
      { Message: 'The vocabulary acme-terms does not exist.' },
    );

    const error = await parts.catch((caught: unknown) => caught);

    expect(APICallError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      statusCode: 400,
      message: 'Amazon Transcribe BadRequestException: The vocabulary acme-terms does not exist.',
    });
    expect(socket.closedWith).toBe(1000);
  });

  it('fails when Amazon closes the socket before the audio ended', async () => {
    const result = await model().doStream({
      audio: new ReadableStream<Uint8Array>(),
      inputAudioFormat: PCM,
    });

    const parts = collect(result.stream);
    FakeSocket.last!.open();
    FakeSocket.last!.serverClose(1011);

    await expect(parts).rejects.toThrow('Amazon Transcribe closed the stream (1011).');
  });

  it('closes the socket and cancels the audio on abort', async () => {
    const controller = new AbortController();
    const cancel = vi.fn();
    const result = await model().doStream({
      audio: new ReadableStream<Uint8Array>({ cancel }),
      inputAudioFormat: PCM,
      abortSignal: controller.signal,
    });

    const parts = collect(result.stream);
    FakeSocket.last!.open();
    controller.abort();

    await expect(parts).rejects.toThrow();
    expect(FakeSocket.last!.closedWith).toBe(1000);
    expect(cancel).toHaveBeenCalled();
  });

  it('refuses audio Amazon cannot take', async () => {
    await expect(
      model().doStream({ audio: audio([]), inputAudioFormat: { type: 'audio/pcmu', rate: 8000 } }),
    ).rejects.toSatisfy(InvalidArgumentError.isInstance);
    await expect(
      model().doStream({ audio: audio([]), inputAudioFormat: { type: 'audio/pcm', rate: 96000 } }),
    ).rejects.toSatisfy(InvalidArgumentError.isInstance);
  });

  it('reports missing credentials as a LoadAPIKeyError', async () => {
    await expect(
      model({ credentials: () => Promise.reject(new Error('no keys')) }).doStream({
        audio: audio([]),
        inputAudioFormat: PCM,
      }),
    ).rejects.toSatisfy(LoadAPIKeyError.isInstance);
  });

  it('does not transcribe recorded clips', async () => {
    await expect(model().doGenerate()).rejects.toSatisfy(UnsupportedFunctionalityError.isInstance);
  });
});

describe('BedrockTranscribeModel usage and vendor errors', () => {
  function seconds(count: number) {
    return audio(Array.from({ length: count * 4 }, () => new Uint8Array(8000)));
  }

  it('reports the seconds of audio sent, which Amazon bills, not the end of the last word', async () => {
    const result = await model().doStream({ audio: seconds(10), inputAudioFormat: PCM });
    const parts = collect(result.stream);
    const socket = FakeSocket.last!;

    socket.open();
    await vi.waitFor(() => expect(socket.sent).toHaveLength(41));

    socket.transcript([
      {
        ResultId: 'r',
        StartTime: 0.1,
        EndTime: 2,
        IsPartial: false,
        Alternatives: [{ Transcript: 'hello' }],
      },
    ]);

    socket.serverClose();

    expect((await parts).at(-1)).toMatchObject({ type: 'finish', durationInSeconds: 10 });
  });

  it('reports streamed silence as the seconds sent', async () => {
    const result = await model().doStream({ audio: seconds(3), inputAudioFormat: PCM });
    const parts = collect(result.stream);
    const socket = FakeSocket.last!;

    socket.open();
    await vi.waitFor(() => expect(socket.sent).toHaveLength(13));
    socket.serverClose();

    expect((await parts).at(-1)).toMatchObject({ type: 'finish', durationInSeconds: 3 });
  });

  it('keeps the exception name and status when the exception body is not JSON', async () => {
    const result = await model().doStream({ audio: audio([]), inputAudioFormat: PCM });
    const parts = collect(result.stream);
    const socket = FakeSocket.last!;

    socket.open();

    socket.receive(
      {
        ':message-type': { type: 'string', value: 'exception' },
        ':exception-type': { type: 'string', value: 'LimitExceededException' },
      },
      'Rate exceeded',
    );

    const error = await parts.catch((caught: unknown) => caught);

    expect(APICallError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      statusCode: 429,
      isRetryable: true,
      message: 'Amazon Transcribe LimitExceededException: Rate exceeded',
    });
  });
});

describe('bedrock provider transcription', () => {
  it('serves bedrock/transcribe from the Bedrock entry and refuses other ids', () => {
    const provider = bedrockProvider.build({
      region: 'eu-west-1',
      accessKeyId: 'AKID',
      secretAccessKey: 'secret',
      vocabularyName: 'acme-terms',
    });

    expect(transcription(provider, 'transcribe').model).toBeInstanceOf(BedrockTranscribeModel);
    expect(() => transcription(provider, 'whisper')).toThrow(NoSuchModelError);
  });

  it('signs with the entry region, keys and vocabulary', async () => {
    const WebSocketSpy = vi.fn(function (this: unknown, url: string) {
      return new FakeSocket(url);
    });

    vi.stubGlobal('WebSocket', WebSocketSpy);
    const provider = bedrockProvider.build({
      region: 'eu-west-1',
      accessKeyId: 'AKID',
      secretAccessKey: 'secret',
      vocabularyName: 'acme-terms',
    });

    await transcription(provider, 'transcribe').doStream({
      audio: audio([]),
      inputAudioFormat: PCM,
    });

    const url = new URL(String(WebSocketSpy.mock.calls[0]?.[0]));

    expect(url.host).toBe('transcribestreaming.eu-west-1.amazonaws.com:8443');
    expect(url.searchParams.get('X-Amz-Credential')).toMatch(
      /^AKID\/\d{8}\/eu-west-1\/transcribe\//,
    );
    expect(url.searchParams.get('vocabulary-name')).toBe('acme-terms');
  });

  it('refuses a Bedrock API key alone, which cannot sign Transcribe', async () => {
    vi.stubEnv('AWS_ACCESS_KEY_ID', '');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', '');
    const provider = bedrockProvider.build({ region: 'us-east-1', apiKey: 'bedrock-api-key' });

    await expect(
      transcription(provider, 'transcribe').doStream({ audio: audio([]), inputAudioFormat: PCM }),
    ).rejects.toSatisfy(LoadAPIKeyError.isInstance);
  });

  it('is in the catalog as a streaming transcription model priced per audio minute', () => {
    expect(DEFAULT_MODEL_CATALOG.get('bedrock/transcribe')).toMatchObject({
      operations: ['audio.transcriptions'],
      capabilities: { streaming: true },
      cost: { audio_minute: 0.024 },
    });
  });
});

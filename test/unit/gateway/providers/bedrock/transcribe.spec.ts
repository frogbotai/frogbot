import {
  APICallError,
  InvalidArgumentError,
  LoadAPIKeyError,
  NoSuchModelError,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bedrockProvider } from '../../../../../packages/gateway/src/providers/bedrock/index.js';
import { BedrockTranscribeModel } from '../../../../../packages/gateway/src/providers/bedrock/transcribe/index.js';
import { presignTranscribeUrl } from '../../../../../packages/gateway/src/providers/bedrock/transcribe/sign.js';
import { DEFAULT_MODEL_CATALOG } from '../../../../../packages/gateway/src/providers/catalog.data.js';
import {
  audio,
  collect,
  CREDENTIALS,
  decodeSent,
  FakeSocket,
  model,
  PCM,
  transcription,
} from './transcribeFakes.js';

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

  it.each(['AccessDeniedException', 'UnrecognizedClientException'])(
    'gives %s the status of a refused key, so the mic says transcription is unavailable',
    async (name) => {
      const result = await model().doStream({ audio: audio([]), inputAudioFormat: PCM });
      const parts = collect(result.stream);
      FakeSocket.last!.open();

      FakeSocket.last!.receive(
        {
          ':message-type': { type: 'string', value: 'exception' },
          ':exception-type': { type: 'string', value: name },
        },
        { Message: 'Refused.' },
      );

      await expect(parts).rejects.toMatchObject({ statusCode: 403 });
    },
  );

  it('splits audio that piled up into AudioEvents of at most one second, the most Amazon takes', async () => {
    const second = PCM.rate * 2;
    const backlog = Uint8Array.from({ length: second * 2.5 }, (_, index) => index % 251);
    const result = await model().doStream({ audio: audio([backlog]), inputAudioFormat: PCM });

    void collect(result.stream);
    const socket = FakeSocket.last!;
    socket.open();

    await vi.waitFor(() => expect(decodeSent(socket).at(-1)?.body).toEqual([]));

    const bodies = decodeSent(socket).map(({ body }) => body);

    expect(bodies.map((body) => body.length)).toEqual([second, second, second / 2, 0]);
    expect(Uint8Array.from(bodies.flat())).toEqual(backlog);

    socket.serverClose();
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

  it.each([
    ['us-west-2', 'transcribestreaming.us-west-2.amazonaws.com:8443'],
    ['cn-north-1', 'transcribestreaming.cn-north-1.amazonaws.com.cn:8443'],
    ['eusc-de-east-1', 'transcribestreaming.eusc-de-east-1.amazonaws.eu:8443'],
    ['us-isob-east-1', 'transcribestreaming.us-isob-east-1.sc2s.sgov.gov:8443'],
  ])('signs %s against its partition endpoint', async (region, host) => {
    await model({ region }).doStream({ audio: audio([]), inputAudioFormat: PCM });

    const url = new URL(FakeSocket.last!.url);

    expect(url.host).toBe(host);
    expect(url.searchParams.get('X-Amz-Credential')).toContain(`/${region}/transcribe/`);
  });

  it.each(['evil.example/x?', '-', 'us-', '-us', 'a'.repeat(64)])(
    'refuses %s, which is not one DNS label, before signing',
    async (region) => {
      await expect(
        model({ region }).doStream({ audio: audio([]), inputAudioFormat: PCM }),
      ).rejects.toSatisfy(
        (error) => InvalidArgumentError.isInstance(error) && error.argument === 'region',
      );
      expect(FakeSocket.last).toBeUndefined();
    },
  );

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

  it('leaves an ambient AWS_SESSION_TOKEN off explicit long-term keys, as Bedrock chat does', async () => {
    vi.stubEnv('AWS_SESSION_TOKEN', 'ambient-token-from-the-instance-role');
    const WebSocketSpy = vi.fn(function (this: unknown, url: string) {
      return new FakeSocket(url);
    });

    vi.stubGlobal('WebSocket', WebSocketSpy);
    const provider = bedrockProvider.build({
      region: 'us-east-1',
      accessKeyId: 'AKIDLONGTERM',
      secretAccessKey: 'long-term-secret',
    });

    await transcription(provider, 'transcribe').doStream({
      audio: audio([]),
      inputAudioFormat: PCM,
    });

    const url = new URL(String(WebSocketSpy.mock.calls[0]?.[0]));

    expect(url.searchParams.has('X-Amz-Security-Token')).toBe(false);
  });

  it('keeps AWS_SESSION_TOKEN with keys that also come from the environment', async () => {
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'ASIAENV');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'env-secret');
    vi.stubEnv('AWS_SESSION_TOKEN', 'env-session-token');
    const WebSocketSpy = vi.fn(function (this: unknown, url: string) {
      return new FakeSocket(url);
    });

    vi.stubGlobal('WebSocket', WebSocketSpy);
    const provider = bedrockProvider.build({ region: 'us-east-1' });

    await transcription(provider, 'transcribe').doStream({
      audio: audio([]),
      inputAudioFormat: PCM,
    });

    const url = new URL(String(WebSocketSpy.mock.calls[0]?.[0]));

    expect(url.searchParams.get('X-Amz-Security-Token')).toBe('env-session-token');
  });

  it('reports a connection Amazon refuses as an access error, so the mic says it is unavailable', async () => {
    const result = await model().doStream({ audio: audio([]), inputAudioFormat: PCM });
    const parts = collect(result.stream);
    const socket = FakeSocket.last!;

    socket.readyState = 3;
    socket.onerror?.({ type: 'error' });
    socket.onclose?.({ code: 1006, reason: '' });

    await expect(parts).rejects.toMatchObject({
      name: 'AI_APICallError',
      statusCode: 403,
      message: expect.stringContaining('https://docs.frogbot.ai/ai/overview#amazon-transcribe'),
    });
  });

  it('refuses a Bedrock API key alone, which cannot sign Transcribe', async () => {
    vi.stubEnv('AWS_ACCESS_KEY_ID', '');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', '');
    const provider = bedrockProvider.build({ region: 'us-east-1', apiKey: 'bedrock-api-key' });

    await expect(
      transcription(provider, 'transcribe').doStream({ audio: audio([]), inputAudioFormat: PCM }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        LoadAPIKeyError.isInstance(error) &&
        error.message.includes('https://docs.frogbot.ai/ai/overview#amazon-transcribe'),
    );
  });

  it('is in the catalog as a streaming transcription model priced per audio minute', () => {
    expect(DEFAULT_MODEL_CATALOG.get('bedrock/transcribe')).toMatchObject({
      operations: ['audio.transcriptions'],
      capabilities: { streaming: true },
      cost: { audio_minute: 0.024 },
    });
  });
});

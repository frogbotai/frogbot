import type { Experimental_TranscriptionModelV4StreamPart as StreamPart } from '@ai-sdk/provider';
import { EventStreamCodec, type MessageHeaders } from '@smithy/eventstream-codec';

import {
  BedrockTranscribeModel,
  type BedrockTranscribeSettings,
} from '../../../../../packages/gateway/src/providers/bedrock/transcribe/index.js';
import {
  type AIProvider,
  requireTranscriptionModel,
} from '../../../../../packages/gateway/src/providers/registry.js';

const codec = new EventStreamCodec(
  (bytes: Uint8Array) => new TextDecoder().decode(bytes),
  (text: string) => new TextEncoder().encode(text),
);

export const CREDENTIALS = {
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
  sessionToken: 'session-token',
};

export class FakeSocket {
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

export function model(settings: Partial<BedrockTranscribeSettings> = {}) {
  return new BedrockTranscribeModel({
    region: 'us-west-2',
    credentials: () => Promise.resolve(CREDENTIALS),
    webSocket: FakeSocket,
    ...settings,
  });
}

export function audio(chunks: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);

      controller.close();
    },
  });
}

export async function collect(stream: ReadableStream<StreamPart>) {
  const parts: StreamPart[] = [];

  for await (const part of stream) parts.push(part);

  return parts;
}

export function decodeSent(socket: FakeSocket) {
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

export const PCM = { type: 'audio/pcm', rate: 16000 };

export function transcription(provider: AIProvider, modelName: string) {
  const resolved = requireTranscriptionModel({
    instance: provider,
    modelName,
    providerName: 'bedrock',
  });

  if (resolved.specificationVersion !== 'v4' || !resolved.doStream) {
    throw new Error('bedrock/transcribe must stream.');
  }

  return { doStream: resolved.doStream.bind(resolved), model: resolved };
}

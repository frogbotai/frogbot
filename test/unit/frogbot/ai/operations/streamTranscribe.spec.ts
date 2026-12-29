import {
  type Experimental_TranscriptionModelV4StreamPart as TranscriptionModelV4StreamPart,
  type TranscriptionModelV4,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import type { Gateway } from '@frogbotai/gateway';
import { MockTranscriptionModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';

import { streamTranscribeOperation } from '../../../../../packages/frogbot/src/ai/operations/streamTranscribe.js';
import type { SanitizedAIConfig } from '../../../../../packages/frogbot/src/ai/types.js';
import type { Logger } from '../../../../../packages/frogbot/src/frogbot.js';

function streamOf<T>(parts: T[]) {
  return new ReadableStream<T>({
    start(controller) {
      parts.forEach((part) => controller.enqueue(part));
      controller.close();
    },
  });
}

function dictate(doStream: NonNullable<TranscriptionModelV4['doStream']>) {
  const finish = vi.fn(() => Promise.resolve());
  const operation = () => ({
    start: () => Promise.resolve(),
    finish,
    transcribeModel: () => new MockTranscriptionModelV4({ doStream }),
  });

  const result = streamTranscribeOperation(
    {
      gateway: { operation } as unknown as Gateway,
      config: { routers: {} } as SanitizedAIConfig,
      logger: {} as Logger,
    },
    {
      model: 'openai/whisper-1',
      audio: streamOf([new Uint8Array(4800)]),
      inputAudioFormat: { type: 'audio/pcm', rate: 24_000 },
    },
  );

  return { result, finish };
}

describe('streamTranscribeOperation', () => {
  it('streams any model whose provider streams it, whatever the catalog says', async () => {
    const parts: TranscriptionModelV4StreamPart[] = [
      { type: 'stream-start', warnings: [] },
      { type: 'finish', text: 'Hello there', segments: [], language: 'en', durationInSeconds: 1 },
    ];

    const { result } = dictate(() => Promise.resolve({ stream: streamOf(parts) }));

    expect(await (await result).text).toBe('Hello there');
  });

  it("rejects with the AI SDK's error when the provider can't stream the model", async () => {
    const { result, finish } = dictate(() =>
      Promise.reject(new UnsupportedFunctionalityError({ functionality: 'streaming' })),
    );

    await expect(result).rejects.toSatisfy(UnsupportedFunctionalityError.isInstance);
    expect(finish).toHaveBeenCalled();
  });

  it('leaves any other failure to the stream', async () => {
    const { result } = dictate(() => Promise.reject(new Error('No connection.')));

    await expect((await result).text).rejects.toThrow('No connection.');
  });
});
